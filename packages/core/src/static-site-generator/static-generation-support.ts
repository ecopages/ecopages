import { appLogger } from '../global/app-logger.ts';
import type { StaticEcoPageComponent } from '../types/contracts.ts';
import type {
	ExplicitViewRendererResolver,
	PageRendererResolver,
	StaticGenerationRendererResolver,
} from '../route-renderer/route-renderer.ts';
import type { PathExpansion, StaticGenerationRoute, TemplateRoute } from '../router/server/route-registry.ts';
import { compileSegmentPattern, hasLiteralRouteExtension } from '../router/server/segment-path-matcher.ts';

/** The routes static generation renders, with the Dynamic Page entries and route templates it plans. */
export type StaticGenerationRouteSource = {
	listStaticGenerationRoutes(input: { runtimeOrigin: string }): Promise<readonly StaticGenerationRoute[]>;
	listDynamicPagePathExpansions?(input: { runtimeOrigin: string }): Promise<readonly PathExpansion[]>;
	templateRoutes?: readonly TemplateRoute[];
};

export type StaticPageRouteRendererFactory = PageRendererResolver;

export type ExplicitStaticRouteRendererFactory = ExplicitViewRendererResolver;

export type StaticGenerationRendererFactory = StaticGenerationRendererResolver;

/**
 * @remarks
 * Static generation stores pages with route-specific props before the renderer prepares each route. The props type is
 * intentionally erased here; rendering remains responsible for interpreting that page's props.
 */
export type StaticGenerationPage = StaticEcoPageComponent<any>;

export const STATIC_SITE_GENERATOR_ERRORS = {
	ROUTE_RENDERER_FACTORY_REQUIRED: 'RouteRendererFactory is required for render strategy',
	unsupportedBodyType: (bodyType: string) => `Unsupported body type for static generation: ${bodyType}`,
	missingIntegration: (routePath: string) =>
		`View at ${routePath} is missing component identity integration. Ensure it's defined with eco.page().`,
	noRendererForIntegration: (integrationName: string) => `No renderer found for integration: ${integrationName}`,
	dynamicRouteRequiresPaths: (routePath: string) =>
		`Dynamic route ${routePath} requires paths to be defined on the view.`,
	unmatchedListedPath: (routePath: string, pathname: string) =>
		`app.static('${routePath}'): "paths" lists "${pathname}", which the route does not match, so a request for it would never reach this view. Remove it from paths.`,
} as const;

function describeThrownValue(value: unknown): string {
	if (!(value instanceof Response)) return String(value);
	const location = value.headers.get('Location');
	const answer = `a ${value.status} response${location === null ? '' : ` that redirects to ${location}`}`;
	return `It answered with ${answer}, which a static file cannot. Set cache: 'dynamic' on the Page to render it per request.`;
}

/** Logs a failed route and returns the page failure the build reports for it. */
export function createStaticGenerationPageError(route: string, error: unknown, label = 'static page'): Error {
	const cause = error instanceof Error ? error : new Error(describeThrownValue(error));
	appLogger.error(`Error generating ${label} for ${route}:`, cause);
	return new Error(`Failed to generate ${label} for ${route}`, { cause });
}

export async function runWithConcurrency<T>(
	items: readonly T[],
	concurrency: number,
	worker: (item: T) => Promise<void>,
): Promise<void> {
	if (items.length === 0) {
		return;
	}

	const limit = Math.max(1, concurrency);
	let nextIndex = 0;

	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (nextIndex < items.length) {
			const currentIndex = nextIndex++;
			await worker(items[currentIndex]!);
		}
	});

	await Promise.all(runners);
}

/**
 * Whether a Page's route pattern claims a literal extension, `/[slug].xml` for a file route or `/feeds/:name.xml` for
 * an explicit one, so it writes that file as named.
 */
export function claimsLiteralExtension(routePattern: string, syntax: 'filesystem' | 'explicit'): boolean {
	return hasLiteralRouteExtension(
		compileSegmentPattern(routePattern, syntax),
		syntax === 'explicit' ? 'explicit' : 'page',
	);
}
