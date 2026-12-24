import type { EcoComponentConfig, ResolvedLazyTrigger } from '../../../types/contracts.ts';
import type { AssetDefinition, ProcessedAsset } from '../../../assets/asset-processing-service/index.ts';
import {
	uniqueIslandIntegrationNames,
	type IslandClientAssets,
	type PageClientBrowserAssets,
	type PageClientPlan,
} from './page-client-plan.ts';

/** Builds the browser assets of one Integration's islands, and of the plan's lazy entries when it groups them in. */
export type IslandAssetsBuilder = (plan: PageClientPlan) => Promise<IslandClientAssets>;

export type BuildPageClientBrowserAssetsInput = {
	plan: PageClientPlan;
	/** Name of the Integration that owns the Page. */
	integrationName: string;
	/** Answers the builder of an Integration, or `undefined` for one that hydrates no islands. */
	resolveIslandAssetsBuilder(integrationName: string): Promise<IslandAssetsBuilder | undefined>;
	processLazyEntries(entries: AssetDefinition[]): Promise<ProcessedAsset[]>;
	applyPendingLazyTriggers(assets: ProcessedAsset[], configs: EcoComponentConfig[]): ResolvedLazyTrigger[];
};

/**
 * Builds island and lazy-entry browser assets from a page client plan.
 *
 * @remarks
 * The Page's own Integration builds first, then every other one with islands on the plan. Lazy entries are built
 * once: by the first Integration that includes them in its build, or here as one batch when none does.
 */
export async function buildPageClientBrowserAssets(
	input: BuildPageClientBrowserAssetsInput,
): Promise<PageClientBrowserAssets> {
	const { lazyConfigs } = input.plan;
	const processedAssets: ProcessedAsset[] = [];
	let { plan } = input;

	for (const integrationName of new Set([input.integrationName, ...uniqueIslandIntegrationNames(plan)])) {
		const buildIslandAssets = await input.resolveIslandAssetsBuilder(integrationName);
		if (!buildIslandAssets) continue;
		const built = await buildIslandAssets(plan);
		processedAssets.push(...built.processedAssets);
		if (built.processedAssets.some((asset) => Boolean(asset.attributes?.['data-eco-lazy-key']))) {
			plan = { ...plan, lazyClientEntries: [] };
		}
	}

	if (plan.lazyClientEntries.length > 0) {
		processedAssets.push(...(await input.processLazyEntries(plan.lazyClientEntries)));
	}

	return { processedAssets, lazyTriggers: input.applyPendingLazyTriggers(processedAssets, lazyConfigs) };
}
