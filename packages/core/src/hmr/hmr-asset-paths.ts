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
 * Appends a cache-busting query parameter for hot module imports, and the vendor graph version of the document that
 * imports the module when it has one.
 */
export function withModuleCacheBust(moduleUrl: string, timestamp?: number, graphVersion?: string | null): string {
	const basePath = stripModuleUrlQuery(moduleUrl);
	const busted = `${basePath}?t=${timestamp ?? Date.now()}`;
	return graphVersion ? withGraphVersion(busted, graphVersion) : busted;
}
