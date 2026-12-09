/**
 * Where a request lands relative to the Base Path: inside it (`site`, with its Site Path), at the bare prefix, which
 * answers a redirect to the prefix with a trailing slash, or outside it.
 */
export type BasePathMount =
	| { readonly kind: 'site'; readonly pathname: string }
	| { readonly kind: 'redirect'; readonly location: string }
	| { readonly kind: 'outside' };

/**
 * Resolves `url` against `basePath`, matching whole segments of the raw pathname, case-sensitively.
 *
 * @remarks
 * With no Base Path every request is inside, with its pathname as the Site Path. `/sub` redirects to `/sub/` and keeps
 * the query; `/subway` and `/Sub/` are outside.
 */
export function resolveMount(url: URL, basePath: string): BasePathMount {
	const { pathname } = url;
	if (basePath === '') return { kind: 'site', pathname };
	if (pathname === basePath) return { kind: 'redirect', location: `${basePath}/${url.search}` };
	if (!pathname.startsWith(`${basePath}/`)) return { kind: 'outside' };
	return { kind: 'site', pathname: pathname.slice(basePath.length) };
}

/**
 * The response of a request that is not inside the Base Path: a 308 for the bare prefix, which keeps the method and
 * body, and a plain 404 otherwise, with no app page, since the app does not own that path.
 */
export function createMountResponse(mount: Exclude<BasePathMount, { kind: 'site' }>): Response {
	if (mount.kind === 'redirect') {
		return new Response(null, { status: 308, headers: { Location: mount.location } });
	}
	return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

/** The Site Path of `url`, or `undefined` when it is not inside the Base Path. */
export function sitePathnameOf(url: URL, basePath: string): string | undefined {
	const mount = resolveMount(url, basePath);
	return mount.kind === 'site' ? mount.pathname : undefined;
}
