import { fileSystem } from '@ecopages/file-system';
import { path, type PathApi } from '@ecopages/file-system/path';
import { isPathInside } from './path-containment.ts';
import { realpathIfPresent } from './realpath-if-present.ts';
import { findWorkspaceRoot } from './workspace-root.ts';

const DENIED_FILE_NAMES = new Set(['.env', '.npmrc', '.yarnrc.yml']);
const GIT_FOLDER = /\/\.git\//iu;
const DENIED_EXTENSIONS = ['.crt', '.pem', '.key', '.p12', '.pfx', '.cer', '.der'];

/**
 * Whether the path `file` names a file that is denied: the dev server never serves it, and a build never copies it for
 * code that names it, whatever folder holds it.
 *
 * @remarks
 * Vite 8's default `server.fs.deny`, matched as Vite matches it, without case and at any depth: `.env`, `.env.*`,
 * `*.{crt,pem,key,p12,pfx,cer,der}`, `.npmrc`, `.yarnrc.yml`, and any file inside a `.git` folder. A file named `.git`,
 * such as a worktree's pointer, is not inside one, and neither is a file of an app that lies in a `.git` folder itself,
 * as a worktree there does ({@link isInGitFolder}). An extension is compared with the end of the name, since a file
 * named `.pem` has no extension to `path.extname`.
 */
export function isDeniedFile(file: string, appRoot: string): boolean {
	const name = file.slice(file.lastIndexOf('/') + 1).toLowerCase();
	return (
		DENIED_FILE_NAMES.has(name) ||
		name.startsWith('.env.') ||
		DENIED_EXTENSIONS.some((extension) => name.endsWith(extension)) ||
		(GIT_FOLDER.test(file) && isInGitFolder(file, appRoot))
	);
}

/**
 * Whether a folder on the way to `file` is a `.git` folder: below the app or its workspace for a file in one of them,
 * and anywhere for any other file.
 */
function isInGitFolder(file: string, appRoot: string): boolean {
	const root = [appRoot, realpathIfPresent(appRoot), findWorkspaceRoot(appRoot)].find((folder) =>
		isPathInside(file, folder),
	);
	return GIT_FOLDER.test(root === undefined ? file : `/${path.relative(root, file)}`);
}

/**
 * Each folder on the way to the absolute path `file`, below its root, and `file` itself, in order.
 *
 * @remarks
 * The root is a drive or, for a Windows network path, a server and its share, which are no folders to look at: asking
 * for the server alone fails.
 */
export function pathsOnTheWay(file: string, { parse }: Pick<PathApi, 'parse'> = path): string[] {
	const { root } = parse(file);
	const segments = file.slice(root.length).split('/');
	return segments.map((_, index) => `${root}${segments.slice(0, index + 1).join('/')}`);
}

/** `file` with the first symbolic link on its way replaced by the link's target, or `undefined` when it has none. */
function followFirstLink(file: string): string | undefined {
	const link = pathsOnTheWay(file).find((candidate) => fileSystem.lstat(candidate).isSymbolicLink);
	if (link === undefined) return undefined;
	return path.join(path.resolve(path.dirname(link), fileSystem.readlink(link)), file.slice(link.length));
}

/** The most links one path is followed through, as Linux limits it. */
const MAX_LINKS = 40;

/**
 * The denied path ({@link isDeniedFile}) that `file` leads to: `file` as written, a path a symbolic link on its way
 * leads through, or `realFile`, the file it ends at. `undefined` when none of them is denied.
 *
 * @remarks
 * A `.env` that links to `env/production` holds a secret though the file it ends at has another name, and so does a
 * plain name that reaches it through that link. A path that cannot be followed counts as denied.
 */
export function findDeniedPath(file: string, realFile: string, appRoot: string): string | undefined {
	if (isDeniedFile(file, appRoot)) return file;
	let current: string | undefined = file;
	try {
		for (let links = 0; current !== realFile && links < MAX_LINKS; links++) {
			current = followFirstLink(current);
			if (current === undefined) break;
			if (isDeniedFile(current, appRoot)) return current;
		}
	} catch {
		return file;
	}
	if (isDeniedFile(realFile, appRoot)) return realFile;
	return current === undefined || current === realFile ? undefined : file;
}

/** Whether `file` leads to a denied file, by {@link findDeniedPath}. */
export function reachesDeniedFile(file: string, realFile: string, appRoot: string): boolean {
	return findDeniedPath(file, realFile, appRoot) !== undefined;
}
