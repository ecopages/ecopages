import { flattenMiddleware, isAnyoneStage, isGuardStage } from '../../../middleware/create-middleware.ts';
import { segmentPathPatternKey } from '../../../router/server/segment-path-matcher.ts';
import type { ApiHandler } from '../../../types/contracts.ts';

type RouteMiddleware = ApiHandler['middleware'];

const hasGuard = (middleware: RouteMiddleware): boolean => flattenMiddleware(middleware).some(isGuardStage);

/** Whether a route's own list says who may open it: a guard, `anyone`, or an empty list for a route that is open. */
const namesCallers = (middleware: NonNullable<RouteMiddleware>): boolean =>
	middleware.length === 0 ||
	flattenMiddleware(middleware).some((stage) => isGuardStage(stage) || isAnyoneStage(stage));

/**
 * What the route `name` lacks of the middleware of `wildcard`, which matches its URL too, or `undefined` when nothing
 * shows that it lacks any.
 */
function describeLostGuard(
	name: string,
	middleware: RouteMiddleware,
	wildcard: { name: string; middleware: RouteMiddleware },
): string | undefined {
	if (flattenMiddleware(wildcard.middleware).every(isAnyoneStage)) return undefined;
	if (middleware === undefined) {
		return `The route ${name} has no middleware, and the middleware of ${wildcard.name} does not run for it, although both match its URL. If that middleware guards the URL, add it to ${name} too. If the route is meant to have none, set \`middleware: []\` on it.`;
	}
	if (namesCallers(middleware) || !hasGuard(wildcard.middleware)) return undefined;
	return `The route ${name} has middleware but no guard, and the guard of ${wildcard.name} does not run for it, although both match its URL. If ${name} needs that guard, add it there too, in place of any middleware the guard is built on. If everyone may open the route, add \`anyone\` from '@ecopages/core' to it.`;
}

/**
 * Lists one warning per route that may lack a guard which the same path plus a wildcard or catch-all has.
 *
 * @remarks
 * `/admin/*` also matches `/admin`, but a route on `/admin` ranks before it, so the wildcard's middleware does not run
 * there, and nothing else shows it. A route with no `middleware` list is compared with any
 * middleware of the wildcard, since nobody decided about it. A route with middleware of its own is compared by the
 * guards `createGuard()` made, the only middleware known to refuse a request. An empty list, or `anyone`, says that the
 * route is meant to be open.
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

	return routes.flatMap((route) => {
		const wildcardKey = `${route.key === '/' ? '' : route.key}/[...]`;
		return routes
			.filter(({ method, key }) => method === route.method && key === wildcardKey)
			.flatMap((wildcard) => describeLostGuard(route.name, route.middleware, wildcard) ?? []);
	});
}
