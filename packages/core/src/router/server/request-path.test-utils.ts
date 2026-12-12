import { createRequestPath, type RequestPath } from './request-path.ts';
import type { RouteMatch, RouteRegistry } from './route-registry.ts';

/** The Site Path of a URL or request served at the origin root, where the pathname is the Site Path. */
export function requestPathOf(input: string | Request): RequestPath {
	return createRequestPath(new URL(typeof input === 'string' ? input : input.url).pathname);
}

/** Matches a URL served at the origin root against `registry`. */
export function matchUrl(registry: Pick<RouteRegistry, 'matchPath'>, url: string): RouteMatch | null {
	const parsed = new URL(url);
	return registry.matchPath(createRequestPath(parsed.pathname), parsed.searchParams);
}
