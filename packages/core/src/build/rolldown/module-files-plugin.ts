import MagicString from 'magic-string';
import type { RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { isScriptModule } from '../../plugins/eco-factory-calls.ts';
import { reachesDeniedFile } from '../../utils/denied-files.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { findWorkspaceRoot } from '../../utils/workspace-root.ts';
import { findModuleFilePaths, MODULE_LOCATION_PATTERN, type ModuleFilePath } from '../module-files.ts';
import { parserLanguage } from './parser-language.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';
import type { ServerGraphBuildOptions } from './server-graph-plugins.ts';

/** What a path a module names is at build time; `undefined` when nothing is there. */
type SourceTarget = 'file' | 'folder' | 'source' | 'outside' | 'denied' | undefined;

/**
 * Copies the file each literal `new URL('./x', import.meta.url)` of the server graph names, and points the URL at
 * the copy.
 *
 * @remarks
 * An emitted module's `import.meta.url` is its own file in `dist/server/`, so a relative URL would miss the file that
 * lies next to the source. The copy goes beside the graph under a content hash, never to the client output. The
 * expression stays as written when nothing is there at build time, or when `serverFiles` copies the file to the place
 * the expression names. A file outside the workspace, a denied one ({@link reachesDeniedFile}) and a TypeScript source
 * are not copied.
 *
 * Only a literal URL can be rewritten. A path joined to the module's folder, a URL with a computed part and a URL of
 * a folder are reported when they name something that exists beside the source, or are handed to a file system read,
 * since the emitted module will not find it. It runs before the other transforms, on the module's own source.
 */
export function createModuleFilesPlugin(options: ServerGraphBuildOptions): RolldownPlugin {
	const workspaceRoot = fileSystem.realpath(findWorkspaceRoot(options.appRoot));
	const targetOf = (file: string): SourceTarget => {
		if (!fileSystem.exists(file)) return undefined;
		if (fileSystem.isDirectory(file)) return 'folder';
		const real = fileSystem.realpath(file);
		if (reachesDeniedFile(file, real)) return 'denied';
		if (!isPathInside(real, workspaceRoot)) return 'outside';
		return TYPESCRIPT_SOURCE.test(real) ? 'source' : 'file';
	};
	/** Whether `serverFiles` copies `target` itself to the place `literal` names beside the emitted module. */
	const isDeclared = (literal: string, target: string) =>
		!path.normalize(literal).includes('/') &&
		fileSystem.exists(target) &&
		(options.serverFiles?.has(fileSystem.realpath(target)) ?? false);

	const problemOfPath = (found: ModuleFilePath, target: string): string | undefined => {
		if (!found.computed && isDeclared(found.literal, target)) return undefined;
		const named = !isOwnFolder(found.literal) && targetOf(target) !== undefined;
		return named || (found.computed && found.read) ? NOT_COPIED : undefined;
	};
	/** What becomes of one path of the module at `file`: a file to copy, a problem to report, or nothing. */
	const resolvePath = (found: ModuleFilePath, file: string): { copy?: string; problem?: string } => {
		if (found.kind === 'path')
			return { problem: problemOfPath(found, path.resolve(path.dirname(file), found.literal)) };
		const literal = decodeLiteral(found.literal);
		if (literal === undefined) return {};
		const target = path.resolve(path.dirname(file), literal);
		if (isDeclared(literal, target)) return {};
		const kind = targetOf(target);
		if (kind === undefined) return {};
		if (kind === 'file') return { copy: target };
		if (kind === 'folder') return { problem: isOwnFolder(literal) ? undefined : NOT_COPIED };
		return { problem: REFUSED[kind] };
	};
	const report = (file: string, code: string, { start, end }: ModuleFilePath, problem: string) => {
		const line = code.slice(0, start).split('\n').length;
		options.onUnresolvedModuleFile?.(
			`${toRootRelativePath(options.appRoot, file)}:${line}: ${code.slice(start, end)} ${problem}`,
		);
	};

	return {
		name: 'ecopages-server-graph-module-files',
		transform: {
			order: 'pre',
			filter: { code: MODULE_LOCATION_PATTERN },
			handler(code, id, meta) {
				const file = fromRolldownModuleId(id);
				if (id.startsWith('\0') || !isScriptModule(file) || file.includes('/node_modules/')) return null;
				const { program } = parseModuleSource(id, code, {
					sourceType: 'module',
					lang: parserLanguage(meta.moduleType),
				});
				const source = new MagicString(code);
				for (const found of findModuleFilePaths(program, code)) {
					const { copy, problem } = resolvePath(found, file);
					if (problem) report(file, code, found, problem);
					if (!copy) continue;
					const name = path.basename(copy);
					const reference = this.emitFile({ type: 'asset', name, source: fileSystem.readFileAsBuffer(copy) });
					const suffix = found.suffix ? `${JSON.stringify(found.suffix)}, ` : '';
					source.overwrite(
						found.start,
						found.end,
						`new URL(${suffix}import.meta.ROLLUP_FILE_URL_${reference})`,
					);
				}
				return source.hasChanged()
					? { code: source.toString(), map: source.generateMap({ hires: true }) }
					: null;
			},
		},
	};
}

const NOT_COPIED =
	"names a path next to the source, which the built server does not have: there, the module's folder is dist/server. Name each file with new URL('./<file>', import.meta.url), which the build copies, or list the files in serverFiles and read them by name from the module's folder.";

/** TypeScript and JSX, which the built server would have to compile to run. */
const TYPESCRIPT_SOURCE = /\.(?:[cm]?tsx?|jsx)$/iu;

/** What a refused file is told. */
const REFUSED = {
	outside:
		'names a file outside the workspace, which the build does not copy, so the built server will not find it. Move it into the workspace, or list it in serverFiles.',
	denied: 'names a file the build does not copy on its own, since it is a .env file, a key or certificate, .npmrc, .yarnrc.yml or part of .git, or a link to one. The built server will not find it. Read a secret from the environment, or list the file in serverFiles when the server must have it in dist/server.',
	source: 'names a TypeScript or JSX source file, which the build does not copy, since the copy would not be compiled. Import the module instead, or list the file in serverFiles when the server reads its text.',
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
