import MagicString from 'magic-string';
import type { RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { isScriptModule } from '../../plugins/eco-factory-calls.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { reachesDeniedFile } from '../../utils/denied-files.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { findWorkspaceRoot } from '../../utils/workspace-root.ts';
import { findModuleFilePaths, MODULE_LOCATION_PATTERN, type ModuleFilePath } from '../module-files.ts';
import { parserLanguage } from './parser-language.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';

export type ModuleFilesOptions = {
	/** The absolute path of each file `serverFiles` copies beside the graph under its basename. */
	serverFiles: readonly string[];
	/** Called with the module, the line and the reason for each path that will not lead to its file in the built server. */
	onProblem: (problem: string) => void;
};

/** What a path names at build time. */
type SourceTarget = {
	kind: 'file' | 'folder' | 'special' | 'source' | 'outside' | 'denied';
	/** The real path the kind was judged by, the only one a copy reads. */
	real: string;
};

/** What becomes of a URL: the name of the file beside the graph it now leads to, a problem to report, or nothing. */
type ResolvedUrl = { name?: string; problem?: string };

/**
 * Points each literal `new URL('./x', import.meta.url)` of the server graph at a copy of its file beside the graph.
 *
 * @remarks
 * An emitted module's `import.meta.url` is its own file in `dist/server/`, so a relative URL would miss the file that
 * lies next to the source. A file `serverFiles` declares is already copied there, so its URL leads to that copy. Any
 * other is copied once the graph is written, never to the client output, by the file system and not through Rolldown,
 * whose assets are held in memory whole. The name of a copy carries a hash of the file's path, which keeps apart two
 * files of one name.
 *
 * The expression stays as written when nothing is there at build time. A file outside the workspace, a denied one
 * ({@link reachesDeniedFile}), a TypeScript source and anything but a regular file are not copied, and a file that
 * cannot be read does not fail the build: each is reported.
 *
 * Only a literal URL can be rewritten. A path joined to the module's folder, a URL with a computed part and a URL of
 * a folder are reported when they name something that exists beside the source, or are handed to a file system read,
 * since the emitted module will not find it. It runs before the other transforms, on the module's own source.
 */
export function createModuleFilesPlugin(appRoot: string, options: ModuleFilesOptions): RolldownPlugin {
	const workspaceRoot = fileSystem.realpath(findWorkspaceRoot(appRoot));
	const serverFileNames = namesByPath(options.serverFiles);
	/** The files to copy, by the name of the copy, each with the first place that names it. */
	const copies = new Map<string, { real: string; place: string }>();

	const targetAt = (file: string): SourceTarget | undefined => {
		if (!fileSystem.exists(file)) return undefined;
		const real = fileSystem.realpath(file);
		const { isFile, isDirectory } = fileSystem.stat(real);
		if (isDirectory) return { kind: 'folder', real };
		if (reachesDeniedFile(file, real, appRoot)) return { kind: 'denied', real };
		if (!isPathInside(real, workspaceRoot)) return { kind: 'outside', real };
		if (!isFile) return { kind: 'special', real };
		return { kind: TYPESCRIPT_SOURCE.test(real) ? 'source' : 'file', real };
	};
	/** The name of the copy `serverFiles` makes of `file`, or of another path that leads to the same file. */
	const serverFileName = (file: string): string | undefined =>
		serverFileNames.get(file) ??
		(fileSystem.exists(file) ? serverFileNames.get(fileSystem.realpath(file)) : undefined);

	const problemOfPath = (found: ModuleFilePath, target: string): string | undefined => {
		if (!found.computed && serverFileName(target) === found.literal) return undefined;
		const named = !isOwnFolder(found.literal) && fileSystem.exists(target);
		return named || (found.computed && found.read) ? NOT_COPIED : undefined;
	};
	const resolveUrl = (literal: string, folder: string, place: string): ResolvedUrl => {
		const relative = decodeLiteral(literal);
		if (relative === undefined) return { problem: BAD_ESCAPE };
		const file = path.resolve(folder, relative);
		const declared = serverFileName(file);
		if (declared !== undefined) return { name: declared };
		const target = targetAt(file);
		if (target === undefined) return {};
		if (target.kind === 'folder') return { problem: isOwnFolder(relative) ? undefined : NOT_COPIED };
		if (target.kind !== 'file') return { problem: REFUSED[target.kind] };
		const { name: stem, ext } = path.parse(file);
		const name = `${stem}-${contentHash(path.relative(workspaceRoot, target.real), 8)}${ext}`;
		if (!copies.has(name)) copies.set(name, { real: target.real, place });
		return { name };
	};

	return {
		name: 'ecopages-server-graph-module-files',
		transform: {
			order: 'pre',
			filter: { code: MODULE_LOCATION_PATTERN },
			handler(code, id, meta) {
				const file = fromRolldownModuleId(id).replace(/\?.*$/, '');
				if (id.startsWith('\0') || !isScriptModule(file) || file.includes('/node_modules/')) return null;
				const { program } = parseModuleSource(id, code, {
					sourceType: 'module',
					lang: parserLanguage(meta.moduleType),
				});
				const folder = path.dirname(file);
				const source = new MagicString(code);
				for (const found of findModuleFilePaths(program, code)) {
					const { start, end, literal, suffix = '' } = found;
					const line = code.slice(0, start).split('\n').length;
					const place = `${toRootRelativePath(appRoot, file)}:${line}: ${code.slice(start, end)}`;
					const { name, problem }: ResolvedUrl =
						found.kind === 'url'
							? resolveUrl(literal, folder, place)
							: { problem: problemOfPath(found, path.resolve(folder, literal)) };
					if (problem) options.onProblem(`${place} ${problem}`);
					if (name === undefined) continue;
					const url = JSON.stringify(`./${encodeURIComponent(name)}${suffix}`);
					source.overwrite(start, end, `new URL(${url}, import.meta.url)`);
				}
				return source.hasChanged()
					? { code: source.toString(), map: source.generateMap({ hires: true }) }
					: null;
			},
		},
		writeBundle({ dir }) {
			if (dir === undefined) return;
			for (const [name, { real, place }] of copies) {
				const destination = path.join(path.fromNative(dir), name);
				try {
					fileSystem.remove(destination);
					fileSystem.cloneFile(real, destination);
				} catch (error) {
					const code = String((error as { code?: unknown }).code);
					if (!UNREADABLE_CODES.has(code)) throw error;
					options.onProblem(
						`${place} names a file the build could not copy (${code}), so the built server will not find it. Check that the build may read the file.`,
					);
				}
			}
		},
	};
}

/**
 * The basename of each of `files` by its path and by its real path, so a link and the file it leads to find one
 * another. A path declared itself comes before one that only leads to the same file.
 */
function namesByPath(files: readonly string[]): ReadonlyMap<string, string> {
	return new Map([
		...files.map((file) => [fileSystem.realpath(file), path.basename(file)] as const),
		...files.map((file) => [file, path.basename(file)] as const),
	]);
}

/** The errors of a copy whose source cannot be read, was deleted since, or on Windows is locked by another program. */
const UNREADABLE_CODES = new Set(['EACCES', 'EPERM', 'ENOENT', 'EBUSY']);

const NOT_COPIED =
	"names a path next to the source, which the built server does not have: there, the module's folder is dist/server. Name each file with new URL('./<file>', import.meta.url), which the build copies, or list the files in serverFiles and read them by name from the module's folder.";

const BAD_ESCAPE =
	'holds a % that starts no escape, so no file can be read from it. Write the % of a file name as %25.';

/** TypeScript and JSX, which the built server would have to compile to run. */
const TYPESCRIPT_SOURCE = /\.(?:[cm]?tsx?|jsx)$/iu;

/** What a refused file is told. */
const REFUSED = {
	outside:
		'names a file outside the workspace, which the build does not copy, so the built server will not find it. Move it into the workspace, or list it in serverFiles.',
	denied: 'names a file the build does not copy on its own, since it is a .env file, a key or certificate, .npmrc, .yarnrc.yml or part of .git, or a link to one. The built server will not find it. Read a secret from the environment, or list the file in serverFiles when the server must have it in dist/server.',
	source: 'names a TypeScript or JSX source file, which the build does not copy, since the copy would not be compiled. Import the module instead, start a worker with new Worker(new URL(...)) in one expression, or list the file in serverFiles when the server reads its text.',
	special:
		'names something that is not a regular file, such as a socket or a pipe, which the build does not copy. Give the server its absolute path, for example in an environment variable.',
} as const;

/** The path a URL literal names, or `undefined` for one with a malformed escape. */
function decodeLiteral(literal: string): string | undefined {
	try {
		return decodeURIComponent(literal);
	} catch {
		return undefined;
	}
}

/** Whether `literal` names no more than the module's folder or one above it, which code uses as a base. */
function isOwnFolder(literal: string): boolean {
	return path
		.normalize(literal)
		.split('/')
		.every((segment) => segment === '' || segment === '.' || segment === '..');
}
