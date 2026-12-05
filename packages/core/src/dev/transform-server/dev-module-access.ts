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

/**
 * Which files the dev transform server may read, map to a URL, and compile.
 *
 * @remarks
 * A file is judged by its real path, read again on every check, so a link retargeted after a request is judged by its
 * new target. A file whose real path cannot be read is denied.
 *
 * - A file inside a `node_modules` folder of the workspace is a file of an installed package, whatever path reached
 *   it: it is served only once its browser graph allowed it ({@link allowPackageFile}), so a symlink in `src/` does not
 *   open the rest of the package.
 * - Any other file is the app's own: it is served when it lies in `srcDir` or a workspace package, by the path asked
 *   for or by its real path, and its real path lies in the workspace root, as Vite checks `server.fs.allow`.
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

	/** The real path of `filePath` when the server may read it, else `undefined`. */
	authorize(filePath: string): string | undefined {
		const realFile = realpathOrUndefined(filePath);
		if (realFile === undefined) return undefined;
		if (this.allowedPackageFiles.has(realFile)) return realFile;
		const workspaceRoot = this.workspaceRootPath();
		if (workspaceRoot === undefined || !isPathInside(realFile, workspaceRoot)) return undefined;
		if (path.relative(workspaceRoot, realFile).split('/').includes('node_modules')) return undefined;
		const normalized = path.resolve(filePath);
		const inRoot = (root: string) => isPathInside(normalized, root) || isPathInside(realFile, root);
		return this.srcRelativePath(realFile) !== undefined ||
			this.srcRelativePath(normalized) !== undefined ||
			this.workspacePackageRoots.some(inRoot)
			? realFile
			: undefined;
	}

	/** Allows the file of an installed package at real path `realFile`, a module its browser graph reached. */
	allowPackageFile(realFile: string): void {
		this.allowedPackageFiles.add(realFile);
	}

	/** Whether the file at `filePath` is an installed package's module its browser graph reached. */
	isAllowedPackageFile(filePath: string): boolean {
		const realFile = realpathOrUndefined(filePath);
		return realFile !== undefined && this.allowedPackageFiles.has(realFile);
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
