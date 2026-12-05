import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import { DEV_TRANSFORM_URL_PREFIX, stripModuleUrlQuery } from '../../hmr/hmr-asset-paths.ts';
import { decodeHmrDynamicSegments, encodeHmrDynamicSegments } from '../../hmr/hmr-entrypoint-output.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { PLAIN_CSS_KINDS, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';

export { DEV_TRANSFORM_URL_PREFIX } from '../../hmr/hmr-asset-paths.ts';

const PAGE_SOURCE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.mdx', '.md'] as const;
const FS_URL_SEGMENT = '@fs';

function toDevTransformUrlPath(relativeOrAbsolutePath: string): string {
	const relativePathJs = relativeOrAbsolutePath.replace(/\.(tsx?|jsx?|mdx?)$/, '.js');
	return encodeHmrDynamicSegments(relativePathJs).split('/').map(encodeURIComponent).join('/');
}

/**
 * The files outside `srcDir` and the workspace package roots the server may serve, by real path: the modules of
 * installed packages a registered entrypoint reached.
 */
export type AllowedModuleFiles = ReadonlySet<string>;

function realpathOf(filePath: string): string | undefined {
	try {
		return path.fromNative(fileSystem.realpath(filePath));
	} catch {
		return undefined;
	}
}

/**
 * Whether the server may read `filePath`: it lies in an allowed root and its real path in `servingRoot`, or its real
 * path is an allowed file.
 *
 * @remarks
 * The roots, `srcDir` and the workspace packages, are the app's own code, so a symlink in one is followed, but only to
 * a file inside `servingRoot`, the real path of the workspace (`findWorkspaceRoot`), as Vite checks
 * `server.fs.allow` on the real path. A file that does not exist yet passes on its path, and reading it fails. A file
 * of an installed package is allowed only by its real path, so a link in the package to a file the browser graph never
 * reached is not served.
 */
function isAllowedModuleFile(
	filePath: string,
	allowedRoots: readonly string[],
	allowedFiles?: AllowedModuleFiles,
	servingRoot?: string,
): boolean {
	const realFile = realpathOf(filePath);
	if (allowedRoots.some((root) => isPathInside(filePath, root))) {
		return servingRoot === undefined || realFile === undefined || isPathInside(realFile, servingRoot);
	}
	return realFile !== undefined && allowedFiles !== undefined && allowedFiles.has(realFile);
}

/**
 * Maps a source entrypoint to the browser URL served by the dev transform server.
 *
 * @remarks
 * Files under `srcDir` keep path-relative URLs. Files in `extraRoots` (workspace
 * packages) and `allowedFiles` (modules of installed packages a registered entrypoint reached) use
 * `/assets/__eco_dev__/@fs/...` so an island outside the app folder can still hydrate. The absolute path follows `@fs/` without its leading `/`, so a Windows path keeps its drive
 * letter as the first segment (`@fs/D%3A/repo/...`).
 */
export function resolveDevTransformModuleUrl(
	srcDir: string,
	entrypointPath: string,
	extraRoots: readonly string[] = [],
	allowedFiles?: AllowedModuleFiles,
	servingRoot?: string,
): string {
	const resolvedSrcDir = path.resolve(srcDir);
	const normalizedEntrypoint = path.resolve(entrypointPath);
	const allowedRoots = [resolvedSrcDir, ...extraRoots.map((root) => path.resolve(root))];
	if (!isAllowedModuleFile(normalizedEntrypoint, allowedRoots, allowedFiles, servingRoot)) {
		throw new Error(
			`[dev-transform] Entrypoint must be under srcDir, a workspace package, or a module of an installed package a registered entrypoint reached: ${entrypointPath}`,
		);
	}
	if (isPathInside(normalizedEntrypoint, resolvedSrcDir)) {
		const relativePath = path.relative(resolvedSrcDir, normalizedEntrypoint);
		return `${DEV_TRANSFORM_URL_PREFIX}/${toDevTransformUrlPath(relativePath)}`;
	}

	const fsPath = toDevTransformUrlPath(normalizedEntrypoint).replace(/^\//, '');
	return `${DEV_TRANSFORM_URL_PREFIX}/${FS_URL_SEGMENT}/${fsPath}`;
}

function resolveExistingModuleFile(
	jsPath: string,
	allowedRoots: readonly string[],
	kinds: StylesheetKinds,
	allowedFiles?: AllowedModuleFiles,
	servingRoot?: string,
): string | undefined {
	if (jsPath.endsWith('.json') || kinds.isStylesheet(jsPath)) {
		if (fileSystem.exists(jsPath) && isAllowedModuleFile(jsPath, allowedRoots, allowedFiles, servingRoot)) {
			return jsPath;
		}
		return undefined;
	}

	const basePath = jsPath.replace(/\.js$/u, '');
	for (const extension of PAGE_SOURCE_EXTENSIONS) {
		const candidate = `${basePath}${extension}`;
		if (fileSystem.exists(candidate) && isAllowedModuleFile(candidate, allowedRoots, allowedFiles, servingRoot)) {
			return candidate;
		}
	}

	return undefined;
}

/**
 * Resolves a dev-transform browser URL back to an on-disk page entrypoint.
 *
 * @remarks
 * Client-side navigation can request page modules that were not registered during
 * the current SSR response. Lazy resolution keeps those URLs materializable on demand.
 */
export function resolveDevTransformModuleSourcePath(
	srcDir: string,
	moduleUrl: string,
	extraRoots: readonly string[] = [],
	kinds: StylesheetKinds = PLAIN_CSS_KINDS,
	allowedFiles?: AllowedModuleFiles,
	servingRoot?: string,
): string | undefined {
	const pathname = stripModuleUrlQuery(moduleUrl);
	const prefix = `${DEV_TRANSFORM_URL_PREFIX}/`;
	if (!pathname.startsWith(prefix)) {
		return undefined;
	}

	const resolvedSrcDir = path.resolve(srcDir);
	const allowedRoots = [resolvedSrcDir, ...extraRoots.map((root) => path.resolve(root))];
	let relativeUrlPath: string;
	try {
		relativeUrlPath = decodeURIComponent(pathname.slice(prefix.length));
	} catch {
		return undefined;
	}
	const fsPrefix = `${FS_URL_SEGMENT}/`;

	if (relativeUrlPath.startsWith(fsPrefix)) {
		const fsPath = decodeHmrDynamicSegments(relativeUrlPath.slice(fsPrefix.length));
		const absoluteJsPath = path.resolve(path.isAbsolute(fsPath) ? fsPath : `/${fsPath}`);
		return resolveExistingModuleFile(absoluteJsPath, allowedRoots, kinds, allowedFiles, servingRoot);
	}

	const decodedRelativePathJs = decodeHmrDynamicSegments(relativeUrlPath);
	return resolveExistingModuleFile(
		path.resolve(resolvedSrcDir, decodedRelativePathJs),
		allowedRoots,
		kinds,
		allowedFiles,
		servingRoot,
	);
}
