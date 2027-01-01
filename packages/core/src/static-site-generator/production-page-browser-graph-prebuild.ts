import { path } from '@ecopages/file-system/path';
import { isProductionRuntime } from '../utils/runtime.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { EcoComponent } from '../types/contracts.ts';
import { getComponentOwner } from '../eco/component-identity.ts';
import type { ExplicitViewRendererResolver, PageRendererResolver } from '../route-renderer/route-renderer.ts';
import type { PlannedRoutePreparation } from '../route-renderer/orchestration/route-pipeline/route-render-orchestrator.ts';
import type {
	IntegrationRenderer,
	PlannedRouteInstance,
	ProductionRoutesPlan,
} from '../route-renderer/orchestration/integration-renderer.ts';
import type { GroupedGraphBuildPlan } from '../route-renderer/orchestration/page-browser-graph/grouped-graph-build-plan.ts';
import { createPageDependencyInstanceKey } from '../route-renderer/orchestration/page-browser-graph/route-instance-key.ts';
import { buildAppBrowserClient } from '../assets/app-browser-client-build.ts';
import { getServerModuleHtmlFiles } from '../build/server/server-modules-manifest.ts';
import { clearProductionAssetLedger, writeProductionAssetLedger } from '../build/production-asset-ledger.ts';
import { prepareAssetDependencies } from '../assets/asset-processing-service/asset-resolver.ts';
import { getPrebuiltHtmlPageModuleScriptUrls } from '../html-pages/html-page-module-script-state.ts';
import { isBundleableScript } from '../assets/asset-processing-service/bundleable-script.ts';
import { resolveIntegrationDependencies } from '../build/app-build-manifest-runtime.ts';

/**
 * Returns whether production should reuse prebuilt Page Browser Graphs.
 *
 * @remarks
 * True only when `NODE_ENV === 'production'`. Independent of `force` and of
 * unified pages-graph env flags.
 */
export function shouldPrebuildProductionPageBrowserGraphs(): boolean {
	return isProductionRuntime();
}

/**
 * Clears in-memory production Page Browser Graph session records.
 *
 * @remarks
 * Clears only the `'production'` policy so a failed or force export cannot reuse staged graph output, forgets the
 * app-wide browser build so a retry of `ecopages build` records only its own outputs, and removes the asset ledger
 * file a previous build wrote. Development session records are left intact.
 */
export function clearProductionPageBrowserGraphSession(appConfig: EcoPagesAppConfig): void {
	const runtime = requireAppRuntime(appConfig);
	requireAppRuntime(appConfig).pageBrowserGraphSession.clearPolicyRecords('production');
	runtime.processedAssets.clearBuildOutputs();
	clearProductionAssetLedger(appConfig);
}

/** Identifies one planned route instance: its file, Params and whether it is a template without a `props` run. */
export function getPlannedRouteKey(instance: PlannedRouteInstance): string {
	const routeFile = path.resolve(instance.routeFile);
	const dependencyInstanceKey = createPageDependencyInstanceKey({ params: instance.params });
	return JSON.stringify([
		routeFile,
		dependencyInstanceKey,
		instance.skipPropsHook ?? false,
		instance.isRouteTemplate ?? false,
	]);
}

function groupRouteInstancesByRenderer(
	routeInstances: readonly PlannedRouteInstance[],
	routeRendererFactory: PageRendererResolver,
): Map<IntegrationRenderer<unknown>, PlannedRouteInstance[]> {
	const instancesByRenderer = new Map<IntegrationRenderer<unknown>, PlannedRouteInstance[]>();
	for (const routeInstance of routeInstances) {
		const renderer = routeRendererFactory.getPageRenderer(routeInstance.routeFile) as IntegrationRenderer<unknown>;
		const instances = instancesByRenderer.get(renderer) ?? [];
		instances.push(routeInstance);
		instancesByRenderer.set(renderer, instances);
	}
	return instancesByRenderer;
}

async function groupPartialComponentsByRenderer(
	appConfig: EcoPagesAppConfig,
	partialExports: ReadonlyMap<string, readonly string[]>,
	routeRendererFactory: PageRendererResolver & Partial<ExplicitViewRendererResolver>,
): Promise<Map<IntegrationRenderer<unknown>, EcoComponent[]>> {
	const componentsByRenderer = new Map<IntegrationRenderer<unknown>, EcoComponent[]>();
	const { moduleLoader } = requireAppRuntime(appConfig);
	const files = [...partialExports.keys()].sort();
	for (const partialFile of files) {
		const loaded = await moduleLoader.importModule<Record<string, unknown>>(partialFile);
		const seen = new Set<EcoComponent>();
		for (const name of partialExports.get(partialFile) ?? []) {
			const exported = loaded[name];
			if (typeof exported !== 'function') continue;
			const component = exported as EcoComponent;
			if (!component.config || seen.has(component)) continue;
			seen.add(component);
			const owner = getComponentOwner(component);
			const renderer = ((owner ? routeRendererFactory.getExplicitViewRenderer?.(owner) : undefined) ??
				routeRendererFactory.getPageRenderer(partialFile)) as IntegrationRenderer<unknown>;
			const list = componentsByRenderer.get(renderer) ?? [];
			list.push(component);
			componentsByRenderer.set(renderer, list);
		}
	}
	return componentsByRenderer;
}

/**
 * Builds the production browser client for the supplied route instances and prepares each of them.
 *
 * @remarks
 * Deduplicates route file + params pairs and plans each renderer's routes, which collects the scripts they bundle
 * without processing them. Components reachable from `app.ts` or Endpoints
 * (`options.partialExports`) are planned alongside routes so their browser entries, bootstraps and CSS join the same
 * app-wide browser build and asset ledger. The app-wide browser build then records every planned script in the asset
 * ledger, and each planned route processes its dependencies through it, so the ledger records everything
 * `ecopages start` serves those routes with. The ledger is then written beside the server bundle, where the Lit
 * static-render worker restores it during the export. A route that fails to plan is left out and reported to
 * `onRouteFailure`. Each Integration's global scripts are resolved once, after the build. With no entries, the build
 * records the identity of the empty output set so built-in error documents also share the app's identity.
 *
 * Returns the preparation of every planned instance that runs its `props` hook, by {@link getPlannedRouteKey}, so
 * static export renders it without running its data hooks again. The caller owns the map for the build; no
 * renderer keeps it.
 */
export async function prebuildProductionPageBrowserGraphs(
	appConfig: EcoPagesAppConfig,
	routeInstances: readonly PlannedRouteInstance[],
	routeRendererFactory: PageRendererResolver & Partial<ExplicitViewRendererResolver>,
	options: {
		onRouteFailure?: (routeInstance: PlannedRouteInstance, error: unknown) => void;
		partialExports?: ReadonlyMap<string, readonly string[]>;
	} = {},
): Promise<Map<string, PlannedRoutePreparation>> {
	const uniqueRouteInstances = [
		...new Map(routeInstances.map((instance) => [getPlannedRouteKey(instance), instance] as const)).values(),
	].sort((left, right) => getPlannedRouteKey(left).localeCompare(getPlannedRouteKey(right)));

	const routePlans: ProductionRoutesPlan[] = [];
	for (const [renderer, instances] of groupRouteInstancesByRenderer(uniqueRouteInstances, routeRendererFactory)) {
		const routePlan = await renderer.planProductionRoutes(instances, {
			onRouteFailure: options.onRouteFailure ?? (() => {}),
		});
		if (routePlan) routePlans.push(routePlan);
	}
	if (options.partialExports?.size) {
		for (const [renderer, components] of await groupPartialComponentsByRenderer(
			appConfig,
			options.partialExports,
			routeRendererFactory,
		)) {
			const partialPlan = await renderer.planProductionPartials(components);
			if (partialPlan) routePlans.push(partialPlan);
		}
	}
	const preparations = new Map<string, PlannedRoutePreparation>();
	await buildAppBrowserClient(
		appConfig,
		[...routePlans.map(({ plan }) => plan), ...collectIntegrationScriptPlans(appConfig)],
		getServerModuleHtmlFiles(appConfig),
	);
	await resolveIntegrationDependencies({ appConfig });
	for (const { prepare } of routePlans) {
		await prepare();
	}
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	for (const { instance, preparation } of routePlans.flatMap((routePlan) => routePlan.preparations)) {
		if (!instance.skipPropsHook) preparations.set(getPlannedRouteKey(instance), preparation);
	}
	return preparations;
}

/**
 * Lists each Integration's global scripts as a plan without routes, so the app-wide build bundles them.
 */
function collectIntegrationScriptPlans(appConfig: EcoPagesAppConfig): GroupedGraphBuildPlan[] {
	return appConfig.integrations.flatMap((integration) => {
		const bundledScripts = prepareAssetDependencies(
			[...integration.getIntegrationDependencies()],
			integration,
			requireAppRuntime(appConfig).sourceKeys,
		).filter(isBundleableScript);
		return bundledScripts.length > 0
			? [{ integrationName: integration.name, bundledScripts, pageClientEntries: [], deliveredStylesheets: [] }]
			: [];
	});
}
