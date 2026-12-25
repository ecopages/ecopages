import { segmentPathPatternKey } from '../../../router/server/segment-path-matcher.ts';
import type { ApiHandler } from '../../../types/contracts.ts';

/**
 * Lists one warning per route without middleware beside the same path plus a wildcard or catch-all that has some.
 *
 * @remarks
 * `/admin/*` also matches `/admin`, but a route on `/admin` ranks before it, so the wildcard's middleware does not run
 * there. When that middleware is a guard, nothing else shows that `/admin` is open. An empty `middleware` list on the
 * route says that it is meant to be, and gives no warning.
 */
export function findRoutesWithoutWildcardMiddleware(
	apiHandlers: readonly Pick<ApiHandler, 'method' | 'path' | 'middleware'>[],
): string[] {
	const routes = apiHandlers.map(({ method, path, middleware }) => ({
		name: `${(method || 'GET').toUpperCase()} ${path}`,
		method: (method || 'GET').toUpperCase(),
		key: segmentPathPatternKey(path, 'api'),
		middleware,
	}));

	return routes
		.filter((route) => route.middleware === undefined)
		.flatMap((route) => {
			const wildcardKey = `${route.key === '/' ? '' : route.key}/[...]`;
			return routes
				.filter(({ method, key, middleware }) => {
					return (
						method === route.method &&
						key === wildcardKey &&
						middleware !== undefined &&
						middleware.length > 0
					);
				})
				.map(
					(wildcard) =>
						`The route ${route.name} has no middleware, and the middleware of ${wildcard.name} does not run for it, although both match its URL. If that middleware guards the URL, add it to ${route.name} too. If the route is meant to have none, set \`middleware: []\` on it.`,
				);
		});
}
