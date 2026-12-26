import type { ApiHandler } from '../../../types/contracts.ts';
import {
	compileSegmentPattern,
	matchSegmentPath,
	segmentPathPatternKey,
} from '../../../router/server/segment-path-matcher.ts';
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

/** The app route with a literal path that `route`, one with params and no catch-all, would answer without it. */
function findLiteralRoute(appRoutes: readonly RouteIdentity[], route: RouteIdentity): RouteIdentity | undefined {
	const pattern = compileSegmentPattern(route.path, 'api');
	const kinds = new Set(pattern.segments.map(({ kind }) => kind));
	if (!kinds.has('parameter') || kinds.has('catch-all') || kinds.has('wildcard')) return undefined;
	return appRoutes.find(
		({ method, path }) =>
			(method || 'GET').toUpperCase() === (route.method || 'GET').toUpperCase() &&
			compileSegmentPattern(path, 'api').segments.every(({ kind }) => kind === 'literal') &&
			matchSegmentPath(route.path, path, 'api') !== null,
	);
}

/**
 * Lists one warning per app route that takes requests from an Integration's: one with its method and pattern, which
 * then never answers, or a literal path that a param of it would take.
 */
export function findAppRoutesOnIntegrationRoutes(routes: readonly RouteIdentity[]): string[] {
	const appRoutes = routes.filter((route) => route.integration === undefined);
	const appRoutesByKey = new Map(appRoutes.map((route) => [routeKey(route), route]));
	return routes.flatMap((route) => {
		if (route.integration === undefined) return [];
		const integrationRoute = `"${route.integration}" Integration route ${route.method} ${route.path}`;
		const same = appRoutesByKey.get(routeKey(route));
		if (same) {
			return [
				`The app route ${same.method} ${same.path} and the ${integrationRoute} answer the same requests. The app route answers them; the Integration's never runs.`,
			];
		}
		const literal = findLiteralRoute(appRoutes, route);
		if (!literal) return [];
		return [
			`The app route ${literal.method} ${literal.path} takes an address of the ${integrationRoute}. The app route answers it; the Integration's never does.`,
		];
	});
}
