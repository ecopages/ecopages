import { path } from '@ecopages/file-system/path';

import { DEV_TRANSFORM_URL_PREFIX, stripModuleUrlQuery } from '../../hmr/hmr-asset-paths.ts';
import { PLAIN_CSS_KINDS, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import type { DevModuleAccess } from './dev-module-access.ts';

export { DEV_TRANSFORM_URL_PREFIX } from '../../hmr/hmr-asset-paths.ts';

/**
 * The extensions of the source modules the server compiles.
 *
 * @remarks
 * A module's URL keeps its source extension, so two modules that differ only in it, such as `a.ts` and `a.tsx`, have
 * URLs of their own that each lead back to their file. The server serves every module as JavaScript, whatever its URL
 * ends in.
 */
const SOURCE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.mdx', '.md', '.mts', '.mjs', '.cjs'];
const FS_URL_SEGMENT = '@fs';

/**
 * @remarks
 * Each segment is percent-encoded, so the brackets of a dynamic route segment become `%5B` and `%5D` and every path,
 * an installed package's `_name_` segments included, decodes back to itself.
 */
function toDevTransformUrlPath(relativeOrAbsolutePath: string): string {
	return relativeOrAbsolutePath.split('/').map(encodeURIComponent).join('/');
}

/**
 * Maps a source entrypoint to the browser URL served by the dev transform server.
 *
 * @remarks
 * Files under `srcDir` keep path-relative URLs, whichever form of `srcDir` the path names. Any other file the server
 * may serve ({@link DevModuleAccess.authorize}), a workspace package's or an allowed module of an installed package,
 * uses `/assets/__eco_dev__/@fs/<real path>` so an island outside the app folder can still hydrate, and two paths of one
 * file share its URL. The absolute path follows `@fs/` without its leading `/`, so a Windows path keeps its drive
 * letter as the first segment (`@fs/D%3A/repo/...`).
 */
export function resolveDevTransformModuleUrl(access: DevModuleAccess, entrypointPath: string): string {
	const srcRelative = access.srcRelativePath(entrypointPath);
	if (srcRelative !== undefined) {
		return `${DEV_TRANSFORM_URL_PREFIX}/${toDevTransformUrlPath(srcRelative)}`;
	}
	const file = access.authorize(entrypointPath);
	if (file === undefined) {
		throw new Error(
			`[dev-transform] Entrypoint must be under srcDir, a workspace package, or a module of an installed package a registered entrypoint reached: ${entrypointPath}`,
		);
	}
	const fsPath = toDevTransformUrlPath(file.realPath).replace(/^\//, '');
	return `${DEV_TRANSFORM_URL_PREFIX}/${FS_URL_SEGMENT}/${fsPath}`;
}

function resolveExistingModuleFile(
	sourcePath: string,
	access: DevModuleAccess,
	kinds: StylesheetKinds,
): string | undefined {
	const served =
		sourcePath.endsWith('.json') ||
		kinds.isStylesheet(sourcePath) ||
		SOURCE_EXTENSIONS.some((extension) => sourcePath.endsWith(extension));
	return served && access.authorize(sourcePath) !== undefined ? sourcePath : undefined;
}

/**
 * Resolves a dev-transform browser URL back to an on-disk page entrypoint the server may serve.
 *
 * @remarks
 * Client-side navigation can request page modules that were not registered during
 * the current SSR response. Lazy resolution keeps those URLs materializable on demand.
 */
export function resolveDevTransformModuleSourcePath(
	access: DevModuleAccess,
	moduleUrl: string,
	kinds: StylesheetKinds = PLAIN_CSS_KINDS,
): string | undefined {
	const pathname = stripModuleUrlQuery(moduleUrl);
	const prefix = `${DEV_TRANSFORM_URL_PREFIX}/`;
	if (!pathname.startsWith(prefix)) {
		return undefined;
	}

	let relativeUrlPath: string;
	try {
		relativeUrlPath = decodeURIComponent(pathname.slice(prefix.length));
	} catch {
		return undefined;
	}
	const fsPrefix = `${FS_URL_SEGMENT}/`;

	if (relativeUrlPath.startsWith(fsPrefix)) {
		const fsPath = relativeUrlPath.slice(fsPrefix.length);
		const absoluteJsPath = path.resolve(path.isAbsolute(fsPath) ? fsPath : `/${fsPath}`);
		return resolveExistingModuleFile(absoluteJsPath, access, kinds);
	}

	return resolveExistingModuleFile(path.resolve(access.srcDir, relativeUrlPath), access, kinds);
}
