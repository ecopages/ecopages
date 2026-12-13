import { SEMANTIC_ERROR_PAGE_PATHNAMES } from '../errors/http-error-page-contract.ts';

const FLAT_PAGE_PATHNAMES: ReadonlySet<string> = new Set(SEMANTIC_ERROR_PAGE_PATHNAMES);

/**
 * Spells a Page's site-root path as the URL its links, canonical URL and sitemap entry use: `/docs/intro/`, the
 * directory form the build writes as `docs/intro/index.html`.
 *
 * @example
 * ```ts
 * toPagePath('/docs/intro'); // '/docs/intro/'
 * withBasePath(toPagePath('/docs/intro')); // '/sub/docs/intro/' with basePath '/sub'
 * ```
 *
 * @remarks
 * It returns a Site Path; `withBasePath()` turns it into the URL the browser requests. Repeated trailing slashes
 * become one, `/` stays `/`, and query and hash are kept. A semantic error page's path, such as `/404`, gets no
 * slash: it is written as `404.html`, the file static hosts serve for a missing URL. Pass only a Page's path: a file
 * path such as `/llms.txt` or `/docs/intro.md` would get a slash.
 *
 * @throws {TypeError} When `path` does not start with exactly one `/`.
 */
export function toPagePath(path: string): string {
	if (!path.startsWith('/') || path.startsWith('//')) {
		throw new TypeError(`Expected a site-root path starting with one "/", received ${JSON.stringify(path)}.`);
	}
	const end = path.search(/[?#]/u);
	const pathname = end === -1 ? path : path.slice(0, end);
	const rest = end === -1 ? '' : path.slice(end);
	const trimmed = pathname.replace(/\/+$/u, '');
	if (trimmed === '') return `/${rest}`;
	return `${trimmed}${FLAT_PAGE_PATHNAMES.has(trimmed) ? '' : '/'}${rest}`;
}

/**
 * A request's raw pathname with repeated slashes collapsed, so it starts with exactly one `/`.
 *
 * @remarks
 * Route matching skips empty segments, so `//docs/intro` reaches the Page `/docs/intro`; a redirect built from the
 * collapsed path stays on the site's origin instead of naming the host `docs`.
 */
export function collapseRequestPathname(pathname: string): string {
	return `/${pathname.replace(/\/{2,}/gu, '/').replace(/^\//u, '')}`;
}

/**
 * The Site Path a request for a route is answered at: the request's pathname spelled as a Page's URL
 * ({@link toPagePath}), or `undefined` when the route claims a literal file extension, so its path is a file name.
 *
 * @remarks
 * The one rule behind every Page URL core derives: static generation renders and lists each Page on it, and the
 * server redirects a request for another spelling of it there.
 */
export function routePagePath(pathname: string, claimsFileExtension: boolean): string | undefined {
	return claimsFileExtension ? undefined : toPagePath(collapseRequestPathname(pathname));
}
