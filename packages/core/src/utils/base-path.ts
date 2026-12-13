import { HMR_WEBSOCKET_PATH, RESOLVED_ASSETS_DIR } from '../constants.ts';

/**
 * The process environment key that carries the app's Base Path.
 *
 * @remarks
 * Config finalization writes it into `process.env` for server code, and every browser build defines it, so one
 * reader, {@link getBasePath}, gives the server render and the hydrated page the same value. It is never a user input.
 */
export const BASE_PATH_ENV = '__ECOPAGES_BASE_PATH__';

/**
 * The process environment key that carries the app's resolved `baseUrl`.
 *
 * @remarks
 * Config finalization writes it into `process.env` for server code, and `ecopages dev` rewrites it when it adopts the
 * origin it binds. Every browser build defines it as `globalThis.location.origin`, the origin the page was loaded
 * from, since a start can serve the bundles on another origin than the one the build recorded. It is never a user
 * input: `ECOPAGES_BASE_URL` is.
 */
export const BASE_URL_ENV = '__ECOPAGES_BASE_URL__';

/**
 * First segments a Base Path may not start with: the root folders of the dev server's own endpoints
 * (`/assets/__eco_dev__`, `/assets/vendors`, `/_hmr`).
 *
 * @remarks
 * The dev server answers those endpoints at the origin root before it resolves the Base Path, so a Base Path inside
 * one of these folders would shadow some of the site's own paths in dev only.
 */
const RESERVED_FIRST_SEGMENTS: readonly string[] = [RESOLVED_ASSETS_DIR, HMR_WEBSOCKET_PATH.slice(1)];

const BASE_PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/u;

/**
 * Normalizes a `basePath` option to `''` for the origin root or `/seg[/seg]`, with no trailing slash.
 *
 * @throws When a segment is empty, `.` or `..`, or holds a character outside `[A-Za-z0-9._~-]`, or the first segment
 * is a root folder of the dev server's endpoints (`assets`, `_hmr`); the error names it.
 */
export function normalizeBasePath(value: string): string {
	const trimmed = value.trim();
	if (trimmed === '' || trimmed === '/') return '';
	const inner = trimmed.replace(/^\//u, '').replace(/\/$/u, '');
	for (const segment of inner.split('/')) {
		if (segment === '' || segment === '.' || segment === '..' || !BASE_PATH_SEGMENT.test(segment)) {
			throw new Error(
				`Invalid basePath ${JSON.stringify(value)}: segment ${JSON.stringify(segment)} is not allowed. Use path segments of letters, digits, ".", "_", "~" and "-", such as "/docs".`,
			);
		}
	}
	const [first = ''] = inner.split('/');
	if (RESERVED_FIRST_SEGMENTS.includes(first)) {
		throw new Error(
			`Invalid basePath ${JSON.stringify(value)}: it cannot start with "/${first}", where the dev server answers its own endpoints. Use another first segment, such as "/docs".`,
		);
	}
	return `/${inner}`;
}

/**
 * Prefixes a site-root path with `basePath`.
 *
 * @remarks
 * Not idempotent: a path that already carries the prefix gets it twice. `'/'` maps to `'/sub/'`.
 *
 * @throws {TypeError} When `path` does not start with exactly one `/`.
 */
export function joinBasePath(basePath: string, path: string): string {
	if (!path.startsWith('/') || path.startsWith('//')) {
		throw new TypeError(`Expected a site-root path starting with one "/", received ${JSON.stringify(path)}.`);
	}
	return `${basePath}${path}`;
}

/**
 * Whether `pathname` lies inside `basePath`: the bare prefix or a path below it, matched by whole segments.
 */
export function isPathWithinBasePath(basePath: string, pathname: string): boolean {
	return basePath === '' || pathname === basePath || pathname.startsWith(`${basePath}/`);
}

/**
 * The Base Path the current process or browser build runs under, `''` at the origin root, or `undefined` before
 * config finalization ran.
 *
 * @remarks
 * The key is spelled out, not read through {@link BASE_PATH_ENV}, because a browser build replaces this exact
 * expression with its define. {@link withBasePath} and {@link isWithinBasePath} read it, so they keep a path as it is
 * before `createApp()`; {@link getBasePath} is the public reader, which throws there instead.
 */
function readBasePath(): string | undefined {
	return process.env.__ECOPAGES_BASE_PATH__;
}

/**
 * The app's `basePath`, normalized: `''` at the origin root, else `/seg[/seg]` with no trailing slash, such as
 * `/repo`.
 *
 * @example
 * ```ts
 * getBasePath(); // '/repo' with basePath 'repo/', '' with none
 * ```
 *
 * @remarks
 * The server and the browser give the same value, which every browser build defines, so markup a client hydrates may
 * depend on it. On the server it holds the app's value once config finalization ran, inside `createApp()`, so call it
 * while rendering or handling a request, not at the top level of a module the app entry imports. To link a path, use
 * {@link withBasePath}.
 *
 * @throws When no app config was finalized in this process, so there is no `basePath` to read.
 */
export function getBasePath(): string {
	const basePath = readBasePath();
	if (basePath === undefined) {
		throw new Error(
			'getBasePath() was called before createApp() finalized the app config. Call it while a Page renders or a handler runs, not at the top level of a module.',
		);
	}
	return basePath;
}

/**
 * Sets the Base Path of the process, which {@link getBasePath} reads on the server.
 *
 * @remarks
 * Called by config finalization, so the last finalized app wins: one Base Path per process, as with `NODE_ENV`.
 */
export function setProcessBasePath(basePath: string): void {
	process.env[BASE_PATH_ENV] = basePath;
}

/**
 * The app's `baseUrl`, the origin absolute URLs start with: the config's value, or `ECOPAGES_BASE_URL`, or the origin
 * `ecopages dev` binds. In the browser it is `location.origin`.
 *
 * @remarks
 * The key is spelled out, not read through {@link BASE_URL_ENV}, because a browser build replaces this exact
 * expression with its define. On the server, call it while rendering or handling a request, as with
 * {@link getBasePath}.
 *
 * The server and the browser can answer differently: the server returns the configured value, the browser the origin
 * it was loaded from, which differs when a start serves the build on another origin. Markup a client hydrates must
 * not depend on it, or hydration mismatches. Use it for output that is never hydrated, such as head metadata, the
 * canonical link, Open Graph tags and JSON-LD.
 *
 * @throws When no app config was finalized in this process, so there is no `baseUrl` to read.
 */
export function getBaseUrl(): string {
	const baseUrl = process.env.__ECOPAGES_BASE_URL__;
	if (!baseUrl) {
		throw new Error(
			'getBaseUrl() was called before createApp() finalized the app config. Call it while a Page renders or a handler runs, not at the top level of a module.',
		);
	}
	return baseUrl;
}

/**
 * Sets the `baseUrl` of the process, which {@link getBaseUrl} reads on the server.
 *
 * @remarks
 * Called by config finalization and by `ecopages dev` when it adopts the origin it binds: one `baseUrl` per process,
 * as with {@link setProcessBasePath}.
 */
export function setProcessBaseUrl(baseUrl: string): void {
	process.env[BASE_URL_ENV] = baseUrl;
}

/**
 * Turns a site-root path into the URL the browser requests under the app's `basePath`.
 *
 * @example
 * ```ts
 * withBasePath('/docs/intro'); // '/sub/docs/intro' with basePath '/sub'
 * ```
 *
 * @remarks
 * Query and hash are kept. With no `basePath`, `path` is returned unchanged. Calling it on a URL it already returned
 * prefixes it twice. On the server, call it while rendering or handling a request; see {@link getBasePath}.
 *
 * @throws {TypeError} When `path` does not start with exactly one `/`.
 */
export function withBasePath(path: string): string {
	return joinBasePath(readBasePath() ?? '', path);
}

/**
 * Builds the absolute URL of a site-root path: `origin`, then the app's `basePath`, then `path`.
 *
 * @example
 * ```ts
 * toAbsoluteUrl('/docs/intro'); // 'https://example.com/sub/docs/intro' with baseUrl 'https://example.com'
 * ```
 *
 * @remarks
 * The default origin is {@link getBaseUrl}, which differs between the server and the browser, so the result of the
 * default must not appear in markup a client hydrates; see {@link getBaseUrl}.
 *
 * @param origin - Another origin to build on than the app's, which {@link getBaseUrl} gives.
 *
 * @throws {TypeError} When `path` does not start with exactly one `/`.
 * @throws When `origin` is omitted on the server before the app config was finalized; see {@link getBaseUrl}.
 */
export function toAbsoluteUrl(path: string, origin: string = getBaseUrl()): string {
	return `${origin.replace(/\/+$/u, '')}${withBasePath(path)}`;
}

/** Whether a URL pathname lies inside the app's `basePath`, matched by whole segments. */
export function isWithinBasePath(pathname: string): boolean {
	return isPathWithinBasePath(readBasePath() ?? '', pathname);
}
