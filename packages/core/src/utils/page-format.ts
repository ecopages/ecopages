import { SEMANTIC_ERROR_PAGE_PATHNAMES } from '../errors/http-error-page-contract.ts';
import type { PageFormat } from '../types/build-types.ts';

export type { PageFormat };

/** The page format of a site that sets none. */
export const DEFAULT_PAGE_FORMAT: PageFormat = 'directory';

/**
 * The process environment key that carries the app's {@link PageFormat}.
 *
 * @remarks
 * Config finalization writes it into `process.env` for server code, and every browser build defines it, so one
 * reader, {@link getPageFormat}, gives the server render and the hydrated page the same value. It is never a user
 * input.
 */
export const PAGE_FORMAT_ENV = '__ECOPAGES_PAGE_FORMAT__';

/** @throws When `value` is neither `'directory'` nor `'file'`. */
export function resolvePageFormat(value: unknown): PageFormat {
	if (value === undefined) return DEFAULT_PAGE_FORMAT;
	if (value !== 'directory' && value !== 'file') {
		throw new Error(`build.pageFormat must be 'directory' or 'file', got ${JSON.stringify(value)}.`);
	}
	return value;
}

const FLAT_PAGE_PATHNAMES: ReadonlySet<string> = new Set(SEMANTIC_ERROR_PAGE_PATHNAMES);

/**
 * Spells a Page's site-root path in `format`: `/docs/intro/` for `'directory'`, `/docs/intro` for `'file'`.
 *
 * @remarks
 * Trailing slashes are replaced, so `/docs/intro` and `/docs/intro/` give the same result, and `/` stays `/`. A
 * semantic error page's path, such as `/404`, has no slash in either format: it is written as `404.html`, the file
 * static hosts serve for a missing URL. Query and hash are kept. Pass only a Page's path: a file path such as `/llms.txt` or `/docs/intro.md` would get a slash
 * under `'directory'`.
 *
 * @throws {TypeError} When `path` does not start with exactly one `/`.
 */
export function formatPagePath(format: PageFormat, path: string): string {
	if (!path.startsWith('/') || path.startsWith('//')) {
		throw new TypeError(`Expected a site-root path starting with one "/", received ${JSON.stringify(path)}.`);
	}
	const end = path.search(/[?#]/u);
	const pathname = end === -1 ? path : path.slice(0, end);
	const rest = end === -1 ? '' : path.slice(end);
	const trimmed = pathname.replace(/\/+$/u, '');
	if (trimmed === '') return `/${rest}`;
	const slash = format === 'directory' && !FLAT_PAGE_PATHNAMES.has(trimmed) ? '/' : '';
	return `${trimmed}${slash}${rest}`;
}

/**
 * The path a request for a Page is redirected to in `format`, from the request's raw pathname.
 *
 * @remarks
 * Route matching skips empty segments, so `//docs/intro` matches the Page `/docs/intro`. Repeated slashes are
 * collapsed first: the result always starts with one `/`, so a redirect to it stays on the site's origin.
 */
export function formatRequestPagePath(format: PageFormat, pathname: string): string {
	const collapsed = `/${pathname.replace(/\/{2,}/gu, '/').replace(/^\//u, '')}`;
	return formatPagePath(format, collapsed);
}

/**
 * The page format the current process or browser build runs with, `'directory'` when none was set.
 *
 * @remarks
 * The key is spelled out, not read through {@link PAGE_FORMAT_ENV}, because a browser build replaces this exact
 * expression with its define. On the server it holds the app's value once config finalization ran, inside
 * `createApp()`, so call {@link toPagePath} while rendering or handling a request, as with `withBasePath()`.
 */
export function getPageFormat(): PageFormat {
	return process.env.__ECOPAGES_PAGE_FORMAT__ === 'file' ? 'file' : DEFAULT_PAGE_FORMAT;
}

/**
 * Sets the page format of the process, which {@link getPageFormat} reads on the server.
 *
 * @remarks
 * Called by config finalization, so the last finalized app wins: one page format per process, as with the Base Path.
 */
export function setProcessPageFormat(format: PageFormat): void {
	process.env[PAGE_FORMAT_ENV] = format;
}

/**
 * Spells a Page's site-root path in the app's `build.pageFormat`, the form its links, canonical URL and sitemap entry
 * use.
 *
 * @example
 * ```ts
 * toPagePath('/docs/intro'); // '/docs/intro/' by default, '/docs/intro' with pageFormat 'file'
 * withBasePath(toPagePath('/docs/intro')); // '/sub/docs/intro/' with basePath '/sub'
 * ```
 *
 * @remarks
 * It returns a Site Path; `withBasePath()` turns it into the URL the browser requests. Query and hash are kept,
 * and `/` stays `/`. Pass only a Page's path, never a file such as `/llms.txt`. On the server, call it while
 * rendering or handling a request; see {@link getPageFormat}.
 *
 * @throws {TypeError} When `path` does not start with exactly one `/`.
 */
export function toPagePath(path: string): string {
	return formatPagePath(getPageFormat(), path);
}
