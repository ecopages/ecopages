import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { appLogger } from '../global/app-logger.ts';
import { resolveIntegrationDependencies } from '../build/app-build-manifest-runtime.ts';
import { getServerGraphPartials, getServerGraphViewPaths } from '../build/server/server-modules-manifest.ts';
import type { PlannedRouteInstance } from '../route-renderer/orchestration/integration-renderer.ts';
import type { PlannedRoutePreparation } from '../route-renderer/orchestration/route-pipeline/route-render-orchestrator.ts';
import type { StaticGenerationRoute } from '../router/server/route-registry.ts';
import {
	getPlannedRouteKey,
	prebuildProductionPageBrowserGraphs,
	shouldPrebuildProductionPageBrowserGraphs,
} from './production-page-browser-graph-prebuild.ts';
import type { PreparedExplicitStaticRoute } from './explicit-static-pages.ts';
import {
	createStaticGenerationPageError,
	type StaticGenerationRendererFactory,
	type StaticGenerationRouteSource,
} from './static-generation-support.ts';

/**
 * The production plan of one build, as static export consumes it.
 *
 * @remarks
 * `preparations` holds each planned Page's preparation until its HTML is rendered. `failed` holds the planning error
 * of each route static export would render, which reports it under the route's URL instead of running its data
 * hooks again.
 */
export type StaticExportRoutePlans = {
	preparations: Map<string, PlannedRoutePreparation>;
	failed: Map<string, unknown>;
};

function describePlannedRoute(appConfig: EcoPagesAppConfig, routeInstance: PlannedRouteInstance): string {
	const relativeFile = path.relative(appConfig.rootDir, routeInstance.routeFile);
	const routeFile = relativeFile && !relativeFile.startsWith('..') ? relativeFile : routeInstance.routeFile;
	const params =
		routeInstance.params && Object.keys(routeInstance.params).length > 0 ? routeInstance.params : undefined;
	return params ? `${routeFile} ${JSON.stringify(params)}` : routeFile;
}

/**
 * Records a route instance the production build could not plan.
 *
 * @remarks
 * A Page static export renders keeps the error, so export reports it under the Page's URL without running its
 * data hooks again. Any other concrete instance, such as a Dynamic Page entry or an `app.static` route, is a page
 * failure that fails the build unless it keeps going. A route template or an imported view is planned without
 * the props a request supplies, so its failure is a warning: `ecopages start` then fails the requests that need
 * a dependency only that plan would have recorded.
 */
function reportRoutePlanFailure(
	appConfig: EcoPagesAppConfig,
	routeInstance: PlannedRouteInstance,
	error: unknown,
	context: { exportedRouteKeys: Set<string>; routePlans: StaticExportRoutePlans; pageFailures: Error[] },
): void {
	const planKey = getPlannedRouteKey(routeInstance);
	if (context.exportedRouteKeys.has(planKey)) {
		context.routePlans.failed.set(planKey, error);
		return;
	}
	const route = describePlannedRoute(appConfig, routeInstance);
	if (routeInstance.isRouteTemplate) {
		appLogger.warn(
			`Could not plan ${route} without request props; \`ecopages start\` fails requests that need a dependency only it declares.`,
			error instanceof Error ? error.message : String(error),
		);
		return;
	}
	context.pageFailures.push(createStaticGenerationPageError(route, error, 'route plan'));
}

/**
 * Plans every route the production build records before static export renders any HTML.
 *
 * @remarks
 * With production browser-graph prebuild on, it plans each exported Page, each Dynamic Page entry, each dynamic route
 * template no entry expands, each view the server graph imports and each explicit static route entry, and returns
 * the preparations static export reuses. An imported view is planned as a partial too, since a handler can render it
 * either way, and a partial has no Page root to hydrate the islands inside it. Otherwise it only resolves the Integrations' dependencies and plans nothing.
 */
export async function planStaticExportRoutes(
	appConfig: EcoPagesAppConfig,
	input: {
		router: StaticGenerationRouteSource;
		baseUrl: string;
		routeRendererFactory?: StaticGenerationRendererFactory;
		routes: readonly StaticGenerationRoute[];
		explicitStaticRoutes: readonly PreparedExplicitStaticRoute[];
		pageFailures: Error[];
	},
): Promise<StaticExportRoutePlans> {
	const routePlans: StaticExportRoutePlans = { preparations: new Map(), failed: new Map() };
	if (!shouldPrebuildProductionPageBrowserGraphs() || !input.routeRendererFactory) {
		await resolveIntegrationDependencies({ appConfig });
		return routePlans;
	}

	const dynamicPageEntries =
		(await input.router.listDynamicPagePathExpansions?.({
			runtimeOrigin: input.baseUrl,
		})) ?? [];
	const expandedRouteFiles = new Set([
		...input.routes.map((route) => route.templateRoute.filePath),
		...dynamicPageEntries.map((route) => route.templateRoute.filePath),
	]);
	const dynamicRouteTemplates = (input.router.templateRoutes ?? [])
		.filter((route) => route.kind !== 'exact' && route.role === 'page' && !expandedRouteFiles.has(route.filePath))
		.map((route) => ({ routeFile: route.filePath, skipPropsHook: true, isRouteTemplate: true }));
	const viewFiles = getServerGraphViewPaths(appConfig);
	const importedViews = viewFiles.map((routeFile) => ({
		routeFile,
		skipPropsHook: true,
		isRouteTemplate: true,
		isView: true,
	}));
	const partialExports = new Map([
		...getServerGraphPartials(appConfig),
		...viewFiles.map((file): [string, string[]] => [file, ['default']]),
	]);
	const exportedRouteKeys = new Set(
		input.routes.map((route) =>
			getPlannedRouteKey({ routeFile: route.templateRoute.filePath, params: route.params }),
		),
	);
	routePlans.preparations = await prebuildProductionPageBrowserGraphs(
		appConfig,
		[
			...input.routes.map((route) => ({
				routeFile: route.templateRoute.filePath,
				params: route.params,
			})),
			...dynamicPageEntries.map((route) => ({
				routeFile: route.templateRoute.filePath,
				params: route.params,
				skipPropsHook: true,
			})),
			...dynamicRouteTemplates,
			...importedViews,
			...input.explicitStaticRoutes.flatMap(({ routeFile, routeEntries }) =>
				routeFile ? routeEntries.map(({ params }) => ({ routeFile, params })) : [],
			),
		],
		input.routeRendererFactory,
		{
			partialExports,
			onRouteFailure: (routeInstance, error) =>
				reportRoutePlanFailure(appConfig, routeInstance, error, {
					exportedRouteKeys,
					routePlans,
					pageFailures: input.pageFailures,
				}),
		},
	);
	return routePlans;
}
