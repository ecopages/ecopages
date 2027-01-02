import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type {
	DocumentRenderOptions,
	EcoComponent,
	EcoPageComponent,
	EcoPageFile,
	HtmlTemplateProps,
	InternalIntegrationRendererRenderOptions,
	InternalRouteRendererOptions,
	PageBrowserGraphResult,
	PagePackageResult,
	PageMetadataProps,
	EcoPageLayoutEntry,
	PageProps,
	PartialRenderOptions,
} from '../../../types/contracts.ts';
import { createPagePackage, type ProcessedAsset } from '../../../assets/asset-processing-service/index.ts';
import { dedupeProcessedAssets } from '../../../assets/processed-asset-dedupe.ts';
import { resolveCacheStrategy } from '../../../page-cache/resolve-cache-strategy.ts';
import { invariant } from '../../../utils/invariant.ts';

type PreparedRenderInputs = {
	Page: EcoPageFile['default'] & Pick<EcoPageComponent<unknown>, 'cache'>;
	HtmlTemplate?: EcoComponent<HtmlTemplateProps>;
	Layouts: EcoComponent[];
	Layout?: EcoComponent;
	layoutEntries?: EcoPageLayoutEntry[];
	props: Record<string, unknown>;
	metadata: PageMetadataProps;
	integrationSpecificProps: Record<string, unknown>;
};

/**
 * Whether the render has the props a `cache` function reads: the `props` hook ran, or the caller passed props.
 *
 * @remarks
 * Build planning prepares a route without running its `props` hook, for a Dynamic Page entry, a route template and
 * an imported view, and no page is rendered from that preparation. A `cache` function called there would read props
 * that were never resolved.
 */
function hasRenderProps(routeOptions: InternalRouteRendererOptions): boolean {
	return !routeOptions.skipPropsHook || routeOptions.props !== undefined;
}

/** The options of a prepared render, which always have its page package. */
export type PreparedRenderOptions<C = unknown> = InternalIntegrationRendererRenderOptions<C> & {
	pagePackage: PagePackageResult;
};

/**
 * Assembles the final integration render options after route prep dependencies resolve.
 */
export function buildPreparedRenderOptions<C = unknown>(input: {
	routeOptions: InternalRouteRendererOptions;
	resolvedInputs: PreparedRenderInputs;
	pageDependencyComponents?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	resolvedDependencies: ProcessedAsset[];
	allDependencies: ProcessedAsset[];
	pageBrowserGraph?: PageBrowserGraphResult;
	appConfig: EcoPagesAppConfig;
}): PreparedRenderOptions<C> {
	const {
		routeOptions,
		resolvedInputs,
		pageDependencyComponents,
		resolvedDependencies,
		allDependencies,
		pageBrowserGraph,
	} = input;
	const { Page, HtmlTemplate, Layouts, Layout, layoutEntries, props, metadata, integrationSpecificProps } =
		resolvedInputs;

	const dedupedDependencies = dedupeProcessedAssets(allDependencies);
	const pagePackage = createPagePackage(dedupedDependencies, { pageBrowserGraph });
	const resolvedProps = props;
	const pageProps = {
		...resolvedProps,
		params: routeOptions.params || {},
		query: routeOptions.query || {},
	};
	const declaredCache = Page.cache;
	const cacheStrategy =
		routeOptions.partial || (typeof declaredCache === 'function' && !hasRenderProps(routeOptions))
			? undefined
			: resolveCacheStrategy(
					declaredCache,
					{
						props: resolvedProps,
						params: routeOptions.params || {},
						query: routeOptions.query || {},
					},
					routeOptions.file,
				);
	const locals = routeOptions.locals;
	let shape: Pick<DocumentRenderOptions<C>, 'HtmlTemplate'> | Pick<PartialRenderOptions<C>, 'partial'>;
	const { partial, ...baseOptions } = routeOptions;
	if (partial) {
		shape = { partial };
	} else {
		invariant(HtmlTemplate !== undefined, `A document render of ${routeOptions.file} needs an Html template.`);
		shape = { HtmlTemplate: HtmlTemplate as EcoComponent<HtmlTemplateProps, C> };
	}
	const preparedOptions = {
		...baseOptions,
		pageDependencyComponents,
		resolvedDependencies,
		pagePackage,
		Layouts,
		Layout,
		layoutEntries,
		props: resolvedProps,
		Page: Page as EcoComponent<PageProps, C>,
		metadata,
		params: routeOptions.params || {},
		query: routeOptions.query || {},
		pageProps,
		locals,
		cacheStrategy,
		...shape,
	};

	return {
		...integrationSpecificProps,
		...preparedOptions,
	};
}
