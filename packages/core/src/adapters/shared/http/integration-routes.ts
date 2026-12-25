import type { ApiHandler } from '../../../types/contracts.ts';
import { segmentPathPatternKey } from '../../../router/server/segment-path-matcher.ts';
import { invariant } from '../../../utils/invariant.ts';
import type { ServedRoute } from './api-request-pipeline.ts';

type RouteIdentity = Pick<ServedRoute, 'method' | 'path' | 'integration'>;

function routeKey({ method, path }: RouteIdentity): string {
	return `${(method || 'GET').toUpperCase()} ${segmentPathPatternKey(path, 'api')}`;
}

/** Fails a route an Integration returned whose path is no path, as `app.get()` does for the app's own. */
export function assertIntegrationRoutePath(
	integration: string,
	{ method, path }: Pick<ApiHandler, 'method' | 'path'>,
): void {
	invariant(
		typeof path === 'string' && path.startsWith('/'),
		`Invalid route path for ${method} in the "${integration}" Integration: ${JSON.stringify(path)}. Route paths must start with '/'.`,
	);
}

/**
 * Fails two Integration routes with one method and pattern, since only the first would ever answer.
 *
 * @remarks
 * `/a/:id` and `/a/[slug]` are the same pattern.
 */
export function assertDistinctIntegrationRoutes(routes: readonly RouteIdentity[]): void {
	const routesByKey = new Map<string, RouteIdentity>();
	for (const route of routes) {
		const key = routeKey(route);
		const first = routesByKey.get(key);
		invariant(
			!first,
			`The "${first?.integration}" Integration route ${first?.method} ${first?.path} and the "${route.integration}" Integration route ${route.method} ${route.path} answer the same requests. Give one of them another path.`,
		);
		routesByKey.set(key, route);
	}
}

/** Lists one warning per app route with the method and pattern of an Integration's, which then never answers. */
export function findAppRoutesOnIntegrationRoutes(routes: readonly RouteIdentity[]): string[] {
	const appRoutesByKey = new Map(
		routes.filter((route) => route.integration === undefined).map((route) => [routeKey(route), route]),
	);
	return routes.flatMap((route) => {
		const appRoute = route.integration === undefined ? undefined : appRoutesByKey.get(routeKey(route));
		if (!appRoute) return [];
		return [
			`The app route ${appRoute.method} ${appRoute.path} and the "${route.integration}" Integration route ${route.method} ${route.path} answer the same requests. The app route answers them; the Integration's never runs.`,
		];
	});
}
