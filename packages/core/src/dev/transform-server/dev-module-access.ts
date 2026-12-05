import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { isPathInside } from '../../utils/path-containment.ts';

export type DevModuleAccessOptions = {
	srcDir: string;
	/** The real roots of the linked workspace packages (`resolveWorkspacePackageWatchRoots`). */
	workspacePackageRoots?: readonly string[];
	/** The real path no file of `srcDir` or a workspace package is served from outside of (`findWorkspaceRoot`). */
	workspaceRoot?: string;
};

/** The real path of `filePath`, or `undefined` when it cannot be read. */
export function realpathOrUndefined(filePath: string): string | undefined {
	try {
		return path.fromNative(fileSystem.realpath(filePath));
	} catch {
		return undefined;
	}
}

const AUTHORIZED = Symbol('authorized');

/**
 * A file the dev transform server may read, judged at the moment {@link DevModuleAccess.authorize} returned it: the
 * one way to the content of a file it serves.
 *
 * @remarks
 * Only `authorize` makes one, so code that holds a path and no `AuthorizedFile` cannot hash, compile or read the
 * file. Its content is read from {@link realPath}, the path the check judged, never from the path asked for, which a
 * link can lead elsewhere.
 */
export class AuthorizedFile {
	/** The path asked for, resolved: the module's identity in URLs and cache keys. */
	readonly requestedPath: string;
	/** The real path the check judged, which every read of the content uses. */
	readonly realPath: string;

	constructor(token: typeof AUTHORIZED, requestedPath: string, realPath: string) {
		if (token !== AUTHORIZED) throw new Error('An AuthorizedFile comes only from DevModuleAccess.authorize');
		this.requestedPath = requestedPath;
		this.realPath = realPath;
	}

	/** The hash of the file's content, or `undefined` when it was deleted since it was authorized. */
	hash(): string | undefined {
		return unlessDeleted(() => fileSystem.hash(this.realPath));
	}

	/** The file's content, or `undefined` when it was deleted since it was authorized. */
	read(): string | undefined {
		return unlessDeleted(() => fileSystem.readFileSync(this.realPath));
	}
}

function unlessDeleted<T>(read: () => T): T | undefined {
	try {
		return read();
	} catch (error) {
		if ((error as { code?: unknown }).code === 'ENOENT') return undefined;
		throw error;
	}
}

const DENIED_FILE_NAMES = new Set(['.env', '.npmrc', '.yarnrc.yml']);
const DENIED_EXTENSIONS = new Set(['.crt', '.pem', '.key', '.p12', '.pfx', '.cer', '.der']);

/**
 * Whether `realFile` is a file the dev server never serves, whatever folder holds it.
 *
 * @remarks
 * Vite 8's default `server.fs.deny`, matched as Vite matches it, without case and at any depth: `.env`, `.env.*`,
 * `*.{crt,pem,key,p12,pfx,cer,der}`, `.npmrc`, `.yarnrc.yml`, and any file inside a `.git` folder. A file named `.git`,
 * such as a worktree's pointer, is not inside one.
 */
function isDeniedFile(realFile: string): boolean {
	const segments = realFile.toLowerCase().split('/');
	const name = segments.at(-1) ?? '';
	return (
		DENIED_FILE_NAMES.has(name) ||
		name.startsWith('.env.') ||
		DENIED_EXTENSIONS.has(path.extname(name)) ||
		segments.slice(0, -1).includes('.git')
	);
}

/**
 * Which files the dev transform server may read, map to a URL, and compile.
 *
 * @remarks
 * A file is judged by its real path, read again on every check, so a link retargeted after a request is judged by its
 * new target. A file whose real path cannot be read is denied, and so is one whose real path Vite's default
 * `server.fs.deny` names ({@link isDeniedFile}), before any other rule: a key, a `.env` file or a file of a `.git` folder
 * is never served, whatever its extension, wherever it lies and whichever browser graph reached it. JSON and the other
 * files of the allowed roots are served, as Vite serves them.
 *
 * - A file whose real path lies in a `node_modules` folder is a file of an installed package, whatever path reached
 *   it: it is served only once its browser graph allowed it ({@link allowPackageFile}), so a symlink in `src/` does not
 *   open the rest of the package. That holds inside `srcDir` too, which contains the app's `node_modules` when
 *   `srcDir` is the app root (`srcDir: '.'`). It is the only kind of file served from outside the workspace root.
 * - Any other file is the app's own: it is served when it lies in `srcDir` or a workspace package, by the path asked
 *   for or by its real path, and its real path lies in the workspace root, as Vite checks `server.fs.allow`. A linked
 *   package whose real folder lies outside the workspace root is not served, though a server compile keyed it.
 *
 * `srcDir` is matched both as configured and by its real path, so a path a resolver returned in either form maps to
 * the same URL.
 */
export class DevModuleAccess {
	readonly srcDir: string;
	private readonly workspacePackageRoots: readonly string[];
	private readonly workspaceRoot: string;
	private realSrcDir: string | undefined;
	private realWorkspaceRoot: string | undefined;
	private readonly allowedPackageFiles = new Set<string>();

	constructor(options: DevModuleAccessOptions) {
		this.srcDir = path.resolve(options.srcDir);
		this.workspacePackageRoots = (options.workspacePackageRoots ?? []).map((root) => path.resolve(root));
		this.workspaceRoot = path.resolve(options.workspaceRoot ?? options.srcDir);
	}

	/** The path of `filePath` relative to `srcDir`, in either of its forms, or `undefined` outside it. */
	srcRelativePath(filePath: string): string | undefined {
		const normalized = path.resolve(filePath);
		if (isPathInside(normalized, this.srcDir)) return path.relative(this.srcDir, normalized);
		const realSrcDir = this.realSourceDir();
		return realSrcDir !== undefined && isPathInside(normalized, realSrcDir)
			? path.relative(realSrcDir, normalized)
			: undefined;
	}

	/** The file at `filePath`, to read from its real path, when the server may read it now, else `undefined`. */
	authorize(filePath: string): AuthorizedFile | undefined {
		const normalized = path.resolve(filePath);
		const realFile = this.authorizedRealPath(normalized);
		return realFile === undefined ? undefined : new AuthorizedFile(AUTHORIZED, normalized, realFile);
	}

	/**
	 * Allows the file of an installed package at real path `realFile`, a module its browser graph reached.
	 *
	 * @remarks
	 * A real path outside every `node_modules` folder is not an installed package's file and is left to the rules for
	 * the app's own files, so a browser graph cannot open a linked folder outside the workspace root.
	 */
	allowPackageFile(realFile: string): void {
		if (realFile.split('/').includes('node_modules')) this.allowedPackageFiles.add(realFile);
	}

	/** Whether the file at `filePath` is an installed package's module its browser graph reached. */
	isAllowedPackageFile(filePath: string): boolean {
		const realFile = realpathOrUndefined(filePath);
		return realFile !== undefined && this.allowedPackageFiles.has(realFile);
	}

	private authorizedRealPath(normalized: string): string | undefined {
		const realFile = realpathOrUndefined(normalized);
		if (realFile === undefined || isDeniedFile(realFile)) return undefined;
		if (this.allowedPackageFiles.has(realFile)) return realFile;
		const workspaceRoot = this.workspaceRootPath();
		if (workspaceRoot === undefined || !isPathInside(realFile, workspaceRoot)) return undefined;
		if (path.relative(workspaceRoot, realFile).split('/').includes('node_modules')) return undefined;
		const inRoot = (root: string) => isPathInside(normalized, root) || isPathInside(realFile, root);
		return this.srcRelativePath(realFile) !== undefined ||
			this.srcRelativePath(normalized) !== undefined ||
			this.workspacePackageRoots.some(inRoot)
			? realFile
			: undefined;
	}

	/**
	 * @remarks
	 * Only a real path is kept: `??=` assigns again while the value is `undefined`, so a folder that does not exist yet
	 * is read again on the next check.
	 */
	private realSourceDir(): string | undefined {
		this.realSrcDir ??= realpathOrUndefined(this.srcDir);
		return this.realSrcDir;
	}

	/** @remarks Kept once read, as {@link realSourceDir} is. */
	private workspaceRootPath(): string | undefined {
		this.realWorkspaceRoot ??= realpathOrUndefined(this.workspaceRoot);
		return this.realWorkspaceRoot;
	}
}
