import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import { DEV_TRANSFORM_URL_PREFIX, stripModuleUrlQuery } from '../../hmr/hmr-asset-paths.ts';
import { decodeHmrDynamicSegments, encodeHmrDynamicSegments } from '../../hmr/hmr-entrypoint-output.ts';
import { PLAIN_CSS_KINDS, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import type { DevModuleAccess } from './dev-module-access.ts';

export { DEV_TRANSFORM_URL_PREFIX } from '../../hmr/hmr-asset-paths.ts';

/**
 * The URL extension of each compiled source extension, in the order a URL's lookup tries them.
 *
 * @remarks
 * The one list URL generation and lookup read, so every module the server names in an import it can also find. A
 * `.mts`, `.mjs` or `.cjs` module keeps its own extension, so each has a URL of its own that leads back to it, and
 * none shares one with a `.ts` or `.js` module beside it; the server serves every module as JavaScript, whatever its
 * URL ends in.
 */
const SOURCE_URL_EXTENSIONS: ReadonlyArray<readonly [source: string, url: string]> = [
	['.tsx', '.js'],
	['.ts', '.js'],
	['.jsx', '.js'],
	['.js', '.js'],
	['.mdx', '.js'],
	['.md', '.js'],
	['.mts', '.mts'],
	['.mjs', '.mjs'],
	['.cjs', '.cjs'],
];
const FS_URL_SEGMENT = '@fs';

function toDevTransformUrlPath(relativeOrAbsolutePath: string): string {
	const entry = SOURCE_URL_EXTENSIONS.find(([source]) => relativeOrAbsolutePath.endsWith(source));
	const urlPath = entry ? `${relativeOrAbsolutePath.slice(0, -entry[0].length)}${entry[1]}` : relativeOrAbsolutePath;
	return encodeHmrDynamicSegments(urlPath).split('/').map(encodeURIComponent).join('/');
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
	jsPath: string,
	access: DevModuleAccess,
	kinds: StylesheetKinds,
): string | undefined {
	if (jsPath.endsWith('.json') || kinds.isStylesheet(jsPath)) {
		return access.authorize(jsPath) === undefined ? undefined : jsPath;
	}

	for (const [source, url] of SOURCE_URL_EXTENSIONS) {
		if (!jsPath.endsWith(url)) continue;
		const candidate = `${jsPath.slice(0, -url.length)}${source}`;
		if (fileSystem.exists(candidate) && access.authorize(candidate) !== undefined) {
			return candidate;
		}
	}

	return undefined;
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
		const fsPath = decodeHmrDynamicSegments(relativeUrlPath.slice(fsPrefix.length));
		const absoluteJsPath = path.resolve(path.isAbsolute(fsPath) ? fsPath : `/${fsPath}`);
		return resolveExistingModuleFile(absoluteJsPath, access, kinds);
	}

	return resolveExistingModuleFile(
		path.resolve(access.srcDir, decodeHmrDynamicSegments(relativeUrlPath)),
		access,
		kinds,
	);
}
