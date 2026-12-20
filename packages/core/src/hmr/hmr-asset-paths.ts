import { RESOLVED_ASSETS_DIR } from '../constants.ts';

export const DEV_TRANSFORM_URL_PREFIX = `/${RESOLVED_ASSETS_DIR}/__eco_dev__`;

export const VENDOR_URL_PREFIX = `/${RESOLVED_ASSETS_DIR}/vendors`;

/**
 * Strips cache-busting query parameters from a browser module URL.
 */
export function stripModuleUrlQuery(moduleUrl: string): string {
	return moduleUrl.split('?')[0] ?? moduleUrl;
}

/**
 * Returns true when a module URL is served by the dev transform server.
 */
export function isDevTransformModuleUrl(moduleUrl: string): boolean {
	return stripModuleUrlQuery(moduleUrl).startsWith(`${DEV_TRANSFORM_URL_PREFIX}/`);
}

/** The query parameter that names the vendor graph version a dev module or vendor URL was written for. */
export const GRAPH_VERSION_PARAM = 'g';

/** The query parameter that names the version of a dev module; see `versionedDevTransformModuleUrl`. */
export const MODULE_VERSION_PARAM = 'v';

/**
 * The request header with which the HMR client asks the dev server what a dev module URL answered when its import
 * failed; see `DevTransformServer`.
 */
export const BUILD_ERROR_PROBE_HEADER = 'X-Eco-Build-Error-Probe';

/**
 * Names the vendor graph version a dev URL was written for.
 *
 * @remarks
 * The dev server answers a request whose version is not the current one with `409` instead of a file of the new
 * graph, so a document never mixes files of two graphs; see `DevTransformServer.tryHandleRequest`.
 */
export function withGraphVersion(url: string, graphVersion: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}${GRAPH_VERSION_PARAM}=${encodeURIComponent(graphVersion)}`;
}

/**
 * Appends a cache-busting query parameter for the hot import of a module the dev transform server does not version.
 */
export function withModuleCacheBust(moduleUrl: string, timestamp?: number): string {
	return `${stripModuleUrlQuery(moduleUrl)}?t=${timestamp ?? Date.now()}`;
}
