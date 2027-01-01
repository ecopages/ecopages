import type { PartialData } from '../../types/partial.ts';
import { collectPageIntegrationDependencies } from './ownership-graph/component-graph-collectors.ts';
/**
 * This module contains the abstract class for the Integration Renderer
 * Every integration renderer should extend this class
 * @module
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig, IHmrManager, InternalComponentRenderInput } from '../../config/internal-types.ts';
import type {
	ComponentRenderInput,
	ComponentRenderResult,
	EcoComponent,
	EcoFunctionComponent,
	EcoPageFile,
	EcoPagesElement,
	BaseIntegrationContext,
	HtmlTemplateProps,
	IntegrationRendererRenderOptions,
	InternalIntegrationRendererRenderOptions,
	PageBrowserGraphContribution,
	PageBrowserGraphContributionContext,
	PageBrowserGraphDeclaration,
	PageMetadataProps,
	RouteRendererBody,
	RouteRendererOptions,
	RouteRenderResult,
} from '../../types/contracts.ts';
import type { EcoPageComponent } from '../../types/eco-api-types.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { getRouteDelivery, RouteDelivery } from './streaming/route-delivery.ts';
import { waitForContent } from './streaming/wait-for-content.ts';
import type { LateStream } from './streaming/late-stream.ts';
import type { RenderDelivery, StreamedRender } from '../../types/streamed-render.ts';
import { FINISHED_HTML_HEADER } from './streaming/finished-html-header.ts';
import {
	type AssetDefinition,
	type AssetResolver,
	type ProcessedAsset,
} from '../../assets/asset-processing-service/index.ts';
import type { AssetProcessingIntegration } from '../../assets/asset-processing-service/asset-processing-integration.ts';
import { resolveAssetProcessingIntegration } from '../../assets/asset-processing-service/asset-processing-integration.ts';
import {
	getAssetDependencyKey,
	getDeclaredDependencyKey,
} from '../../assets/asset-processing-service/asset-dependency-keys.ts';
import { applyAttributesToFirstElement, HtmlTransformerService } from '../../html/html-transformer.service.ts';
import { stampBrowserBuildMeta } from '../../html/browser-build-meta.ts';
import type { HtmlDocumentContribution } from '../../html/html-transformer.service.ts';
import { hasServerTemplate, MissingProductionServerModuleError } from '../../build/server/server-modules-manifest.ts';
import { invariant } from '../../utils/invariant.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import type { SourceKeys } from '../../utils/source-key.ts';
import { toPageRenderError } from '../../errors/page-render-error.ts';
import { DependencyResolverService } from '../page-loading/dependency-resolver.ts';
import { PageModuleLoaderService } from '../page-loading/page-module-loader.ts';
import { getComponentIdentity, getComponentOwner } from '../../eco/component-identity.ts';
import type { StaticComponentRender } from './static-component-renders.ts';
import { addVaryField } from '../../utils/vary-header.ts';
import { getPageCacheHeaders } from '../../page-cache/page-cache-service.ts';
import { assertStreamingPageIsDynamic, isDynamicPage } from '../../eco/page-data-hooks.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { createLiteralPageDeclarationError, isPageDeclaredIn, isUnattributedPage } from '../../eco/page-declaration.ts';
import { OwnershipValidationService, throwIfOwnershipInvalid } from './ownership-graph/ownership-validation.service.ts';
import {
	createPreparedComponentGraphBuilder,
	type PreparedComponentGraph,
	type PreparedComponentGraphNode,
} from './ownership-graph/component-graph.ts';
import { collectComponentGraphWatchPaths } from './ownership-graph/component-graph-collectors.ts';
import {
	assertComponentInPreparedGraph,
	collectPreparedGraphComponents,
} from './ownership-graph/prepared-graph-membership.ts';
import {
	collectPageClientPlan,
	collectPageClientPlanFromGraph,
	planCoversComponents,
	planHasForeignChildDescendants,
	uniqueIslandIntegrationNames,
	type IslandClientAssets,
	type PageClientBrowserAssets,
	type PageClientBuildEntry,
	type PageClientPlan,
} from './ownership-graph/page-client-plan.ts';
import { buildPageClientBrowserAssets } from './ownership-graph/page-client-browser-assets.ts';
import {
	finalizeComponentMarkup,
	finalizeComponentRender,
	getComponentRenderContext,
	runWithComponentRenderContext,
	type WrapContent,
} from '../../eco/component-render-context.ts';
import { getResolvedLazyTriggers, isFactoryComponent } from '../../eco/component-internal-state.ts';
import { placeLazyTriggers } from '../../eco/lazy-trigger-root.ts';
import {
	createRenderSession,
	type RenderSession,
	type RouteRenderContextState,
} from './foreign-child/render-session.ts';
import {
	RouteRenderOrchestrator,
	type PlannedRoutePreparation,
	type RouteHtmlFinalization,
	type RouteRenderOrchestratorResolvedInputs,
} from './route-pipeline/route-render-orchestrator.ts';
import { buildRouteHtmlFinalization } from './route-pipeline/route-html-finalization.service.ts';
import {
	resolvePageDependenciesFromContext,
	type ResolvedPageDependencies,
} from '../page-loading/resolved-page-dependencies.ts';
import type {
	GroupedGraphBuildPlan,
	PlannedPageClientBuildEntry,
} from './page-browser-graph/grouped-graph-build-plan.ts';
import type { ForeignChildInterceptionInput, ForeignChildRuntime } from '../../eco/component-render-context.ts';
import { isMarkupNodeLike, isThenable } from '../../eco/component-render-output.ts';
import {
	getForeignSubtreeResolutionContextKey,
	resolveOwningIntegrationRenderer,
} from './foreign-child/owning-renderer-resolution.ts';
import { keepsLastGoodOutput, showAssetFailure } from '../../assets/asset-processing-service/last-good-output.ts';
import { ensureIntegrationRuntimeReady } from '../../build/app-build-manifest-runtime.ts';
import {
	assignSsrPreloadScripts,
	CustomElementScriptPreloader,
	type SsrScriptAssignment,
	type SsrScriptPreloaderInit,
} from './custom-element-scripts/custom-element-script-preloader.ts';
import {
	createQueuedRuntime,
	executeComponentRender,
	getQueuedRuntimeContext,
	resolveQueuedHtml,
	resolveStringQueuedHtml,
	type ForeignSubtreeExecutionOwningRenderer,
	type QueuedForeignSubtreeResolutionContext,
	type RenderQueuedForeignSubtreeChildren,
} from './foreign-child/foreign-subtree-execution.service.ts';
import {
	renderPageDocumentShell,
	type ComposedPage,
	type DocumentShellLayoutInput,
} from './document-shell/document-shell-render.service.ts';
import {
	resolveInnermostPageLayout,
	resolvePageLayoutComponents,
	resolveRenderLayouts,
} from './document-shell/layout-shell-props.service.ts';
import { ECO_ISLAND_HOST_ATTRIBUTE, stampIslandHost } from '../../islands/island-host.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import { prepareAssetDependencies } from '../../assets/asset-processing-service/asset-resolver.ts';
import { isBundleableScript } from '../../assets/asset-processing-service/bundleable-script.ts';
import { isProductionRuntime } from '../../utils/runtime.ts';
import {
	createLayoutChildrenNotRenderedHandler,
	type LayoutChildrenNotRenderedHandler,
} from './document-shell/layout-children-not-rendered-error.ts';

const syntheticExplicitViewKeys = new WeakMap<object, string>();
let nextSyntheticExplicitViewKey = 0;

/**
 * Stable route key for an explicit view that has no identity file.
 *
 * @remarks
 * Caches keyed by route file, such as the page browser graph, must not treat two such views as one
 * route, so each view object gets its own key.
 */
function getSyntheticExplicitViewKey(integrationName: string, view: object): string {
	let key = syntheticExplicitViewKeys.get(view);
	if (!key) {
		key = `explicit:${integrationName}:${(nextSyntheticExplicitViewKey += 1)}`;
		syntheticExplicitViewKeys.set(view, key);
	}
	return key;
}

/**
 * Response options for an explicit view render.
 */
export interface ExplicitViewResponseOptions {
	partial?: boolean;
	status?: number;
	headers?: HeadersInit;
	nonce?: string;
}

/**
 * Request data an explicit view render forwards to the route pipeline.
 */
export type ExplicitViewRenderContext = ExplicitViewResponseOptions &
	Partial<Pick<RouteRendererOptions, 'params' | 'query' | 'locals' | 'file' | 'request'>> & {
		/**
		 * Whether the response has the cache headers of the view's own Cache Strategy, as that of an `app.static()` route
		 * does. A failed part then fails the render as it does on a Page: unless the strategy is `'dynamic'`, whether or
		 * not the app's cache is on.
		 */
		usesCacheStrategy?: boolean;
	};

export type HtmlDocumentContributionContext<C = EcoPagesElement> = {
	renderOptions?: IntegrationRendererRenderOptions<C>;
	partial?: boolean;
};

export type {
	PageBrowserGraphContribution,
	PageBrowserGraphContributionContext,
	PageBrowserGraphDeclaration,
} from '../../types/contracts.ts';
export {
	selectHydrationIslandEntries,
	type IslandClientAssets,
	type PageClientBrowserAssets,
	type PageClientBuildEntry,
	type PageClientPlan,
} from './ownership-graph/page-client-plan.ts';
export type { HtmlDocumentContribution } from '../../html/html-transformer.service.ts';

export type { LateFrame, RenderDelivery, StreamedRender } from '../../types/streamed-render.ts';

/** Whether the client can take a document that is sent while it renders. */
function canTakeStream(request: Request | undefined): boolean {
	return request !== undefined && request.method !== 'HEAD' && !request.headers.has(FINISHED_HTML_HEADER);
}

export type IntegrationRendererHooks = {
	renderComponent?: (input: ComponentRenderInput) => Promise<ComponentRenderResult>;
	/**
	 * Renders a Page, Layout or Html template of a streamed Page: its shell now, and its late content as it settles.
	 *
	 * @remarks
	 * Core completes the shell and each frame's `html` as it does a finished render. Foreign Subtrees always render
	 * finished. A Page that `composePage` composed with its Layouts comes as one component.
	 */
	streamComponent?: (
		input: ComponentRenderInput,
		delivery: RenderDelivery,
	) => Promise<StreamedRender & Omit<ComponentRenderResult, 'html'>>;
	renderQueuedChildren?: RenderQueuedForeignSubtreeChildren<QueuedForeignSubtreeResolutionContext>;
	/**
	 * Returns `content`, what a Component of this Integration rendered, inside the element `element` describes.
	 *
	 * @remarks
	 * Core calls it for a Component with a lazy script, during its render, and takes the element out of the finished
	 * markup, so its trigger ends up on the first element of the Component. Render it as any element with one child:
	 * `content` can be whatever a Component may return. Text in it must stay text. Attribute values need no escaping.
	 *
	 * Without this hook, a string a Component returns is markup, and any other content core cannot read fails the
	 * render.
	 */
	wrapContent?: WrapContent;
	/**
	 * Prepares the props of each Component the render reaches, before a Foreign Child is queued.
	 *
	 * @remarks
	 * With a promise, the Component call returns one too, so only an Integration whose render waits for async
	 * components may return it.
	 */
	normalizeForeignChildProps?: (
		input: ForeignChildInterceptionInput,
	) => Record<string, unknown> | Promise<Record<string, unknown>>;
	/**
	 * Whether a Component that declares itself an Island renders on its own, with a root of its own in the browser.
	 *
	 * @remarks
	 * Asked for a Component of this Integration inside a render of it. `false` renders it in place, where the tree
	 * around it hydrates it. An Integration without the hook has no such Islands, and the option is an error.
	 */
	isolatesIsland?: (input: ForeignChildInterceptionInput, render: ComponentRenderInput) => boolean;
	/**
	 * Composes the Page and its Layouts into one component, so they render as one tree.
	 *
	 * @remarks
	 * Core renders the result as it renders a Page, through `renderComponent` or `streamComponent`, and resolves the
	 * Foreign Children of the Page and of every Layout. Return `undefined` to have core render each Layout around
	 * the markup inside it. The Integration checks that each Layout rendered its children.
	 */
	composePage?: (input: {
		page: { component: EcoComponent; props: Record<string, unknown> };
		layouts: DocumentShellLayoutInput[];
	}) => ComposedPage | undefined;
	normalizePageModule?: <TPageModule extends EcoPageFile>(file: string, module: TPageModule) => TPageModule;
	/**
	 * Names what one Page adds to its Page Browser Graph.
	 *
	 * @remarks
	 * The production prebuild calls it while it plans routes, before the app-wide browser build exists, so it must
	 * process nothing: return components and scripts in `components` and `bundledScripts`, and core processes
	 * them when it resolves the graph and plans their scripts for the app-wide build.
	 */
	collectPageBrowserGraphContribution?: (
		context: PageBrowserGraphContributionContext,
	) => Promise<PageBrowserGraphDeclaration | undefined>;
	documentContributions?: <C>(context: HtmlDocumentContributionContext<C>) => HtmlDocumentContribution[] | undefined;
	documentAttributes?: <C>(renderOptions: IntegrationRendererRenderOptions<C>) => Record<string, string> | undefined;
	/** Supplies the `pageProps` the Html template receives. */
	documentShellProps?: <C>(renderOptions: IntegrationRendererRenderOptions<C>) => {
		pageProps?: Record<string, unknown>;
	};
	/**
	 * Builds this Integration's island and lazy-entry assets for the grouped page browser plan.
	 *
	 * @remarks
	 * Core calls it for the Integration that owns the Page and for every other one with islands on it. A plan whose
	 * lazy entries an earlier Integration built has none left. Core resolves the lazy triggers from the assets of every
	 * hook.
	 */
	buildIslandClientAssets?: (plan: PageClientPlan) => Promise<IslandClientAssets>;
	/** Collects this Integration's raw island entries for a static production app browser build. */
	collectAppBrowserClientBuildEntries?: (plan: PageClientPlan) => Promise<PageClientBuildEntry[]>;
	beforeRender?: <C>(options: IntegrationRendererRenderOptions<C>) => Promise<void>;
	beforeImportPageModule?: (file: string) => Promise<void>;
	transformDocumentHtml?: (html: string) => string;
	/**
	 * Server-renders the custom elements in a Page document that another Integration produced.
	 *
	 * @remarks
	 * Core calls it on the finished document of a Page that has `ssr: true` scripts assigned to this Integration's
	 * preloader, whichever Integration owns the Page, so an element it registered gets its server output wherever the
	 * markup came from. It must leave markup it already rendered unchanged. Only a string document is passed; any
	 * other body is returned as it is.
	 */
	renderCustomElements?: (html: string) => Promise<string> | string;
	/**
	 * Optional wrapper around the route render, for scoping such as HMR ownership.
	 * @remarks Core already wraps whatever this throws as `Error rendering page`, keeping the original error as `cause`
	 * and passing an `HttpError` or a `Response` through. Do not catch and re-wrap.
	 */
	renderRoute?: <C>(
		renderOptions: IntegrationRendererRenderOptions<C>,
		render: () => Promise<RouteRendererBody>,
	) => Promise<RouteRendererBody>;
	/** Reconciles integration-owned document markup after core transforms the response. */
	finalizeDocument?: <C>(
		body: RouteRendererBody,
		renderOptions: IntegrationRendererRenderOptions<C>,
	) => Promise<RouteRendererBody> | RouteRendererBody;
	renderRemote?: (options: RouteRendererOptions) => Promise<RouteRenderResult | undefined>;
};

export type IntegrationRendererOptions = {
	appConfig: EcoPagesAppConfig;
	assetResolver: AssetResolver;
	assetProcessingIntegration?: AssetProcessingIntegration;
	resolvedIntegrationDependencies?: ProcessedAsset[];
	/** Supplies Integration hooks that override or compose with renderer class defaults. */
	hooks?: IntegrationRendererHooks | IntegrationRendererHookFactory;
};

/** Options available while creating one renderer's Integration hooks. */
/** The Components of a Page tree whose `ssr: true` scripts core assigns to an Integration's preloader. */
export type PageSsrScriptComponents = {
	Page?: EcoComponent | Partial<EcoComponent>;
	Layout?: EcoComponent | Partial<EcoComponent>;
	HtmlTemplate?: EcoComponent | Partial<EcoComponent>;
	Layouts?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	pageDependencyComponents?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
};

export type IntegrationRendererHookFactoryOptions = Omit<IntegrationRendererOptions, 'hooks'> & {
	hooks?: IntegrationRendererHooks;
	/** Resolves component assets with this renderer's dependency rules and active render session. */
	resolveDependencies: (
		components: (EcoComponent | Partial<EcoComponent>)[],
		options?: { preparedGraph?: true },
	) => Promise<ProcessedAsset[]>;
	/** Resolves a declared component asset relative to its owning component file. */
	resolveDependencyPath: (componentDir: string, pathUrl: string) => string;
	/**
	 * Builds the custom-element preloader that evaluates the `ssr: true` scripts core assigns to this Integration.
	 *
	 * @remarks
	 * The preloader follows the Integration's `ssrScriptPreload` declaration, which is the only statement of whether
	 * and what it preloads. Core runs it once per render, over the scripts it assigned from the whole Page tree.
	 * @throws When the Integration declares no `ssrScriptPreload`, since core would assign it no script.
	 */
	createSsrScriptPreloader: (init: SsrScriptPreloaderInit) => CustomElementScriptPreloader;
};

/** Creates the optional hooks for one app-owned renderer instance. */
export type IntegrationRendererHookFactory = (
	options: IntegrationRendererHookFactoryOptions,
) => IntegrationRendererHooks;

type IntegrationRendererConstructionOptions = Omit<IntegrationRendererOptions, 'hooks'> & {
	hooks?: IntegrationRendererHooks | IntegrationRendererHookFactory;
};

/** One route instance the production build plans: a Page with its Params, a route template or a view. */
export type PlannedRouteInstance = {
	routeFile: string;
	params?: RouteRendererOptions['params'];
	query?: RouteRendererOptions['query'];
	skipPropsHook?: RouteRendererOptions['skipPropsHook'];
	isRouteTemplate?: boolean;
	/** A view a route handler may pass to `ctx.render()`, which can stream without being a Dynamic Page. */
	isView?: boolean;
};

/** One renderer's production routes: what they need from the app-wide browser build, and how to prepare them. */
export type ProductionRoutesPlan = {
	plan: GroupedGraphBuildPlan;
	/**
	 * Processes every planned route's dependencies once the app-wide browser build recorded its outputs.
	 *
	 * @remarks
	 * It reuses the inputs planning resolved, so no data hook runs again, and renders nothing. Every dependency
	 * it processes is recorded in the asset ledger, which is what `ecopages start` serves the route from.
	 */
	prepare: () => Promise<void>;
	/** Each planned instance with its preparation, which the build's static export renders the instance with. */
	preparations: ReadonlyArray<{ instance: PlannedRouteInstance; preparation: PlannedRoutePreparation }>;
};

type PlannedRoute = {
	instance: PlannedRouteInstance;
	routeOptions: RouteRendererOptions;
	preparation: PlannedRoutePreparation;
	bundledScripts: AssetDefinition[];
	pageClientEntries: PlannedPageClientBuildEntry[];
	deliveredStylesheets: string[];
};

/**
 * Records in the active render session that `input` rendered `result` as static HTML, unless it is an Island Host,
 * and returns it.
 *
 * @remarks
 * Every Component another Integration renders on a Page passes here, the Html template and nested foreign
 * Components included, so the session knows what a route showed as server HTML only (`StaticComponentRenders`).
 */
function recordStaticRender(input: ComponentRenderInput, result: ComponentRenderResult): ComponentRenderResult {
	const staticRenders = getComponentRenderContext<RouteRenderContextState>()?.renderState?.session?.staticRenders;
	if (staticRenders && result.rootAttributes?.[ECO_ISLAND_HOST_ATTRIBUTE] === undefined) {
		const componentFile = getComponentIdentity(input.component)?.file;
		staticRenders.set(`${result.integrationName}:${componentFile ?? ''}`, {
			integrationName: result.integrationName,
			componentFile,
		});
	}
	return result;
}

/** The stylesheets every route that bundles a script delivers, by the script's declared dependency key. */
function intersectStylesheetsByScript(
	routes: ReadonlyArray<{ scripts: readonly AssetDefinition[]; stylesheets: readonly string[] }>,
	keys: SourceKeys,
): Map<string, string[]> {
	const byScript = new Map<string, string[]>();
	for (const route of routes) {
		for (const key of new Set(route.scripts.map((script) => getDeclaredDependencyKey(script, keys)))) {
			const delivered = byScript.get(key);
			byScript.set(
				key,
				delivered ? delivered.filter((file) => route.stylesheets.includes(file)) : [...route.stylesheets],
			);
		}
	}
	return byScript;
}

/**
 * The error for an app without an Html template, naming a file that would render its Pages.
 *
 * @remarks
 * A JSX template comes first. MDX is suggested only as markup: an `html.mdx` with its own `export default` builds
 * empty Pages. A `.md` file cannot hold the markup.
 */
function missingHtmlTemplateMessage(htmlTemplateKey: string, templatesExt: readonly string[]): string {
	const base = htmlTemplateKey.replace(/html\.[^/]+$/, 'html');
	const extension = templatesExt.find((candidate) => !/\.(mdx?|html)$/u.test(candidate));
	let remedy = `Add ${base}.html, a plain HTML template.`;
	if (extension) {
		remedy = `Add ${base}${extension} with the app's Html template as its default export.`;
	} else if (templatesExt.includes('.mdx')) {
		remedy = `Add ${base}.mdx that writes the <html> element as MDX markup, with {props.children} in its <body> and no export default, or ${base}.html, a plain HTML template.`;
	}
	return `Missing Html template: expected ${base}.<ext> but no such file exists. ${remedy}`;
}

/**
 * The IntegrationRenderer class is an abstract class that provides a base for rendering integration-specific components in the EcoPages framework.
 * It handles the import of page files, collection of dependencies, and preparation of render options.
 * The class is designed to be extended by specific integration renderers.
 */
export abstract class IntegrationRenderer<C = EcoPagesElement> {
	abstract name: string;
	protected appConfig: EcoPagesAppConfig;
	protected assetResolver: AssetResolver;
	protected assetProcessingIntegration?: AssetProcessingIntegration;
	protected htmlTransformer: HtmlTransformerService;
	/** Reports a layout that rendered without its children by the current render mode. */
	protected readonly onLayoutChildrenNotRendered: LayoutChildrenNotRenderedHandler = (error) =>
		createLayoutChildrenNotRenderedHandler({
			staticGeneration: this.appConfig.appRuntime?.staticGenerationActive === true,
			production: isProductionRuntime(),
		})(error);
	protected resolvedIntegrationDependencies: ProcessedAsset[] = [];
	declare protected options: Required<InternalIntegrationRendererRenderOptions>;
	protected dependencyResolverService: DependencyResolverService;
	protected pageModuleLoaderService: PageModuleLoaderService;
	protected routeRenderOrchestrator: RouteRenderOrchestrator;
	protected integrationHooks: IntegrationRendererHooks;
	private ssrScriptPreloader?: CustomElementScriptPreloader;

	protected DOC_TYPE = '<!DOCTYPE html>';

	protected getActiveHmrManager(): IHmrManager | undefined {
		return this.appConfig.appRuntime?.build?.hmr ?? undefined;
	}

	protected getAssetProcessingIntegration(name: string = this.name): AssetProcessingIntegration | undefined {
		return resolveAssetProcessingIntegration(name, this.assetProcessingIntegration, this.appConfig.integrations);
	}

	/**
	 * Activates the owning integration runtime on first render or graph use.
	 */
	protected async ensureIntegrationRuntimeActivated(): Promise<void> {
		await ensureIntegrationRuntimeReady({
			appConfig: this.appConfig,
			integrationName: this.name,
		});
		const integration = this.appConfig.integrations?.find((entry) => entry.name === this.name);
		if (integration?.getResolvedIntegrationDependencies) {
			this.resolvedIntegrationDependencies = integration.getResolvedIntegrationDependencies();
		}
	}

	private assembleGroupedGraphPlan(
		entries: ReadonlyArray<{
			bundledScripts: readonly AssetDefinition[];
			pageClientEntries: readonly PlannedPageClientBuildEntry[];
			deliveredStylesheets: readonly string[];
		}>,
	): GroupedGraphBuildPlan {
		const sourceKeys = requireAppRuntime(this.appConfig).sourceKeys;
		const bundledScripts = new Map<string, AssetDefinition>();
		for (const script of entries.flatMap((entry) => entry.bundledScripts)) {
			bundledScripts.set(getAssetDependencyKey(script, sourceKeys), script);
		}
		return {
			integrationName: this.name,
			bundledScripts: [...bundledScripts.values()],
			pageClientEntries: entries.flatMap((entry) => entry.pageClientEntries),
			deliveredStylesheets: [...new Set(entries.flatMap((entry) => entry.deliveredStylesheets))],
			deliveredStylesheetsByScript: intersectStylesheetsByScript(
				entries.map((entry) => ({
					scripts: [...entry.bundledScripts, ...entry.pageClientEntries.map((item) => item.dependency)],
					stylesheets: entry.deliveredStylesheets,
				})),
				sourceKeys,
			),
		};
	}

	/**
	 * Plans the supplied production route instances without processing any of their assets.
	 *
	 * @remarks
	 * When `onRouteFailure` is provided, failed route instances are reported and left out of the plan. Without it, a
	 * route failure rejects the operation. Returns nothing when no instance could be planned.
	 */
	public async planProductionRoutes(
		instances: ReadonlyArray<PlannedRouteInstance>,
		options?: {
			onRouteFailure?: (routeInstance: PlannedRouteInstance, error: unknown) => void;
		},
	): Promise<ProductionRoutesPlan | undefined> {
		await this.ensureIntegrationRuntimeActivated();
		const plannedRoutes = (
			await Promise.all(
				instances.map(async (routeInstance) => {
					try {
						return await this.planRouteInstance(routeInstance);
					} catch (error) {
						if (!options?.onRouteFailure) throw error;
						options.onRouteFailure(routeInstance, error);
						return undefined;
					}
				}),
			)
		).filter((route) => route !== undefined);
		if (plannedRoutes.length === 0) return undefined;

		return {
			plan: this.assembleGroupedGraphPlan(plannedRoutes),
			prepare: async () => {
				for (const { routeOptions, preparation } of plannedRoutes) {
					await this.runInRenderSession(() =>
						this.routeRenderOrchestrator.prepareRenderOptions(routeOptions, this, preparation),
					);
				}
			},
			preparations: plannedRoutes.map(({ instance, preparation }) => ({ instance, preparation })),
		};
	}

	private preparePartialGraph(component: EcoComponent) {
		this.assertIslandSupport(component);
		const graphBuilder = createPreparedComponentGraphBuilder(this.name);
		graphBuilder.addRoots([{ component, source: 'dependency' }]);
		const graph = graphBuilder.getGraph();
		throwIfOwnershipInvalid(new OwnershipValidationService(this.appConfig).validateGraph(graph));
		this.prepareGraphLazyClientDependencies(graph);
		const clientPlan = collectPageClientPlanFromGraph(graph);
		for (const entry of clientPlan.islandEntries) delete entry.declared;
		const dependencyComponents = graph.nodes
			.filter((node) => node.dependencyCollectionVisible)
			.map((node) => node.component);
		return { graph, clientPlan, dependencyComponents };
	}

	/** Plans assets for Components reachable from the server entry and Endpoints without a Page around them. */
	public async planProductionPartials(
		components: ReadonlyArray<EcoComponent>,
	): Promise<ProductionRoutesPlan | undefined> {
		const uniqueComponents = [...new Set(components)];
		if (uniqueComponents.length === 0) return undefined;
		await this.ensureIntegrationRuntimeActivated();

		const planned = await Promise.all(
			uniqueComponents.map(async (component) => {
				const { clientPlan, dependencyComponents } = this.preparePartialGraph(component);
				const pageClientEntries = await this.collectAppBrowserClientBuildEntries(clientPlan);
				const deliveredStylesheets = this.dependencyResolverService.collectDeliveredStylesheets(
					dependencyComponents,
					this.name,
					true,
				);
				const bundledScripts = this.dependencyResolverService.collectBundleableScripts(
					dependencyComponents,
					this.name,
					true,
				);
				return { clientPlan, pageClientEntries, dependencyComponents, deliveredStylesheets, bundledScripts };
			}),
		);

		return {
			plan: this.assembleGroupedGraphPlan(planned),
			prepare: async () => {
				for (const { dependencyComponents, clientPlan } of planned) {
					await this.runInRenderSession(async () => {
						await this.resolveDependencies(dependencyComponents, { preparedGraph: true });
						await this.buildPageClientBrowserAssets(clientPlan);
					});
				}
			},
			preparations: [],
		};
	}

	/**
	 * Plans one route instance without processing any of its assets.
	 *
	 * @remarks
	 * The scripts the route's render would bundle, from the shell, the page Dependencies, the Page Browser Graph
	 * dependencies and the components and scripts its contribution names, go to `bundledScripts`, prepared as asset
	 * processing prepares them. A Dynamic Page is planned without its `props` hook, which is its request handler: the
	 * build has no request to give it. A plan without the `props` hook also skips `metadata`, which would read props
	 * that were never resolved. Planning does not read metadata, and static export never renders from such a plan.
	 */
	private async planRouteInstance(routeInstance: PlannedRouteInstance): Promise<PlannedRoute> {
		const pageModule = routeInstance.isView
			? await this.importDeclaredPage(routeInstance.routeFile)
			: await this.loadPageModule(routeInstance.routeFile);
		const skipPropsHook = routeInstance.skipPropsHook || isDynamicPage(pageModule.default);
		const routeOptions: RouteRendererOptions = {
			file: routeInstance.routeFile,
			...(routeInstance.isView ? { pageModule } : {}),
			params: routeInstance.params,
			query: routeInstance.query,
			skipPropsHook,
		};
		const resolvedInputs = await this.resolveRouteRenderInputs(routeOptions, {
			skipMetadata: routeInstance.isRouteTemplate || skipPropsHook,
		});
		const graphContext = await this.routeRenderOrchestrator.prepareRouteGraphContext({
			routeOptions,
			resolvedInputs,
			props: resolvedInputs.props,
			renderer: this,
			planning: true,
		});
		this.prepareGraphLazyClientDependencies(graphContext.graph);
		const pageClientEntries = await this.collectAppBrowserClientBuildEntries(
			collectPageClientPlanFromGraph(graphContext.graph),
		);
		const contribution = await this.integrationHooks.collectPageBrowserGraphContribution?.(
			graphContext.graphContext,
		);
		const integration = this.getAssetProcessingIntegration();
		const deliveredStylesheets = [
			...this.dependencyResolverService.collectDeliveredStylesheets(
				graphContext.shellDependencyComponents,
				this.name,
				true,
			),
			...this.dependencyResolverService.collectDeliveredStylesheets(
				graphContext.pageDependencyNodes.map((node) => node.component),
				this.name,
				true,
			),
			...this.dependencyResolverService.collectDeliveredStylesheets(
				[...(contribution?.components ?? [])],
				this.name,
				false,
			),
		];
		const bundledScripts = [
			...this.dependencyResolverService.collectBundleableScripts(
				graphContext.shellDependencyComponents,
				this.name,
				true,
			),
			...this.dependencyResolverService.collectBundleableScripts(
				graphContext.pageDependencyNodes.map((node) => node.component),
				this.name,
				true,
			),
			...this.dependencyResolverService.collectBundleableScripts(
				[...(contribution?.components ?? [])],
				this.name,
				false,
			),
			...prepareAssetDependencies(
				[...(contribution?.dependencies ?? []), ...(contribution?.bundledScripts ?? [])],
				integration,
				requireAppRuntime(this.appConfig).sourceKeys,
			).filter(isBundleableScript),
		];
		return {
			instance: routeInstance,
			routeOptions,
			preparation: { resolvedInputs, graphContext },
			bundledScripts,
			pageClientEntries,
			deliveredStylesheets,
		};
	}

	private async runInRenderSession<T>(run: (session: RenderSession) => Promise<T>): Promise<T> {
		const session = createRenderSession(this.recordsStaticRenders());
		const { value } = await runWithComponentRenderContext(
			{
				currentIntegration: this.name,
				wrapContent: this.integrationHooks.wrapContent,
				renderState: { session },
			},
			() => run(session),
		);
		return value;
	}

	/**
	 * Loads one route module through the owning renderer's import path.
	 *
	 * Request-time infrastructure may need page metadata such as cache strategy or
	 * middleware before full rendering starts. Exposing this narrow entrypoint lets
	 * those callers reuse integration-specific import setup instead of bypassing it
	 * with raw transpiler access. A module that still exports `getStaticProps`,
	 * `getStaticPaths` or `getMetadata` fails here with an error that points to the codemod.
	 * A module that declares `middleware`, `cache` or `stream` outside `eco.page()`, where core ignores it, fails here too.
	 */
	public async loadPageModule(file: string): Promise<EcoPageFile> {
		return this.importRouteModule(file);
	}

	/** Imports a route module and fails unless it is a Page this Integration accepts and can serve as a route. */
	protected async importRouteModule(file: string): Promise<EcoPageFile> {
		const pageModule = await this.importDeclaredPage(file);
		assertStreamingPageIsDynamic(pageModule.default, file);
		return pageModule;
	}

	/**
	 * Imports a module that declares a Page, whether it is served as a route or as a view.
	 *
	 * @remarks
	 * The legacy-export check runs first, so a module that still exports `getStaticProps` gets the codemod message.
	 */
	private async importDeclaredPage(file: string): Promise<EcoPageFile> {
		const pageModule = await this.importPageFile(file);
		this.pageModuleLoaderService.assertNoLegacyPageExports(file, pageModule);
		this.pageModuleLoaderService.assertNoIgnoredPageOptions(file, pageModule);
		this.assertPageModule(file, pageModule);
		return pageModule;
	}

	/**
	 * Fails when the default export of a route module is not a Page that the file itself declares.
	 *
	 * @remarks
	 * A Page is a declared component whose build-time identity names this route file: an `eco.page()` result
	 * (also an HTML Page or an MDX module, which the Integration stamps the same way). The identity transform
	 * stamps the file that holds the literal `eco.page(...)` call, so a Page made by a wrapper in another file,
	 * or re-exported from one, names that other file and fails here. A function with a `config` that fails the
	 * check gets the literal-call message; anything else gets the not-a-Page message with the fixes.
	 * @throws When the module has no default export that is a Page declared in `file`.
	 */
	private assertPageModule(file: string, module: EcoPageFile): void {
		const page = module.default as unknown;
		if (isPageDeclaredIn(file, page, requireAppRuntime(this.appConfig).sourceKeys)) return;
		if (isUnattributedPage(page)) throw createLiteralPageDeclarationError(file);

		const fixes = isPathInside(path.resolve(file), this.appConfig.absolutePaths.pagesDir)
			? ' If the file is not a Page, prefix its name with "_", give it a role suffix such as .server.ts or .script.ts, or move it out of the pages directory.'
			: '';
		throw new Error(
			`[ecopages] ${file} does not default-export a Page the ${this.name} Integration renders (an eco.page() result).${fixes}`,
		);
	}

	/**
	 * Build response headers with optional custom headers.
	 * @param contentType - The Content-Type header value
	 * @param customHeaders - Optional custom headers to merge
	 * @returns Headers object
	 */
	protected buildHeaders(contentType: string, customHeaders?: HeadersInit): Headers {
		const headers = new Headers({ 'Content-Type': contentType });
		if (customHeaders) {
			const incoming = new Headers(customHeaders);
			incoming.forEach((value, key) => headers.set(key, value));
		}
		return headers;
	}

	/**
	 * Create an HTML Response.
	 * @param body - Response body (string or ReadableStream)
	 * @param ctx - Render context with status and headers
	 * @returns Response object
	 */
	protected createHtmlResponse(body: BodyInit, ctx: ExplicitViewResponseOptions): Response {
		return new Response(body, {
			status: ctx.status ?? 200,
			headers: this.buildHeaders('text/html; charset=utf-8', ctx.headers),
		});
	}

	/**
	 * Renders a route page through optional layout and document shells.
	 *
	 * Route rendering and explicit view rendering now share the same renderer-owned
	 * shell composition model. This helper composes page, layout, and html template
	 * renders while threading one execution-scoped renderer cache through every
	 * delegated foreign subtree so foreign shell ownership remains stable and renderer
	 * initialization is reused inside the current request.
	 *
	 * @param input - Page, layout, document, and metadata inputs for the route render.
	 * @returns Final serialized document HTML including the doctype prefix.
	 */
	protected async renderPageWithDocumentShell(input: {
		page: {
			component: EcoComponent;
			props: Record<string, unknown>;
		};
		layout?: {
			component: EcoComponent;
			props?: Record<string, unknown>;
		};
		layouts?: DocumentShellLayoutInput[];
		htmlTemplate: EcoComponent;
		metadata: PageMetadataProps;
		pageProps: Record<string, unknown>;
		transformDocumentHtml?: (html: string) => string;
		foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	}): Promise<string> {
		const layouts = input.layouts ?? (input.layout ? [input.layout] : []);
		const composedPage = this.integrationHooks.composePage?.({
			page: { ...input.page, component: withOwnTrigger(input.page.component) },
			layouts,
		});

		return renderPageDocumentShell(
			{
				renderComponentWithForeignChildren: (renderInput) =>
					this.renderComponentWithForeignChildren(renderInput),
				onLayoutChildrenNotRendered: this.onLayoutChildrenNotRendered,
			},
			{ ...input, layouts, composedPage },
			this.DOC_TYPE,
		);
	}

	private serializeStringRenderChildren(children: ComponentRenderInput['children']): string | undefined {
		if (children === undefined) {
			return undefined;
		}

		if (typeof children === 'string') {
			return children;
		}

		if (isMarkupNodeLike(children) && typeof children.outerHTML === 'string') {
			return children.outerHTML;
		}

		return undefined;
	}

	private assertStringRenderChildren(input: ComponentRenderInput, serializedChildren: string | undefined): void {
		if (input.children === undefined || serializedChildren !== undefined) {
			return;
		}

		const componentFile = input.component.config?.identity?.file ?? 'unknown component';
		const childTag = Object.prototype.toString.call(input.children);

		throw new TypeError(
			`[ecopages] ${this.name} renderer expected serialized children for ${componentFile}, received ${childTag}.`,
		);
	}

	private assertStringRenderContent(input: ComponentRenderInput, content: EcoPagesElement): void {
		if (typeof content === 'string') {
			return;
		}

		const componentFile = input.component.config?.identity?.file ?? 'unknown component';
		const contentTag = Object.prototype.toString.call(content);

		throw new TypeError(
			`[ecopages] ${this.name} renderer expected a string render result for ${componentFile}, received ${contentTag}.`,
		);
	}

	/**
	 * Renders a component that returns markup.
	 *
	 * @remarks
	 * It has no boundary, so content that is late fails the render, through the `delivery` of the input. A subclass
	 * that does the waiting itself leaves the `delivery` out.
	 */
	protected async renderStringComponentWithSerializedChildren(
		input: ComponentRenderInput,
		component: (props: Record<string, unknown>) => Promise<EcoPagesElement> | EcoPagesElement,
	): Promise<ComponentRenderResult> {
		const serializedChildren = this.serializeStringRenderChildren(input.children);
		this.assertStringRenderChildren(input, serializedChildren);

		const props = serializedChildren === undefined ? input.props : { ...input.props, children: serializedChildren };
		const content = await waitForContent(component(props), input.delivery);
		this.assertStringRenderContent(input, content);

		return {
			html: content as string,
			canAttachAttributes: true,
			integrationName: this.name,
		};
	}

	/**
	 * Renders a string-first component, then resolves any queued foreign
	 * boundaries before returning final component HTML.
	 */
	protected async renderStringComponentWithQueuedForeignSubtrees(
		input: ComponentRenderInput,
		component: (props: Record<string, unknown>) => Promise<EcoPagesElement> | EcoPagesElement,
	): Promise<ComponentRenderResult> {
		const componentRender = await this.renderStringComponentWithSerializedChildren(input, component);
		const resolvedRender = await this.resolveQueuedForeignChildren(input, componentRender);
		return this.finalizeIslandComponentRender(input, resolvedRender);
	}

	private async resolveQueuedForeignChildren(
		input: ComponentRenderInput,
		componentRender: ComponentRenderResult,
	): Promise<ComponentRenderResult> {
		const queuedOptions = {
			currentIntegrationName: this.name,
			html: componentRender.html,
			runtimeContext: this.getQueuedForeignSubtreeContext(input),
			getOwningRenderer: (
				integrationName: string,
				rendererCache: Map<string, ForeignSubtreeExecutionOwningRenderer>,
			) => this.resolveOwningRenderer(integrationName, rendererCache),
		};
		const html = this.integrationHooks.renderQueuedChildren
			? await resolveQueuedHtml({
					...queuedOptions,
					renderQueuedChildren: this.integrationHooks.renderQueuedChildren,
				})
			: await resolveStringQueuedHtml(queuedOptions);

		return { ...componentRender, html: placeLazyTriggers(html) };
	}

	constructor({
		appConfig,
		assetResolver,
		assetProcessingIntegration,
		resolvedIntegrationDependencies,
		hooks,
	}: IntegrationRendererConstructionOptions) {
		this.appConfig = appConfig;
		this.assetResolver = assetResolver;
		this.assetProcessingIntegration = assetProcessingIntegration;
		this.htmlTransformer = new HtmlTransformerService();
		this.resolvedIntegrationDependencies = resolvedIntegrationDependencies || [];
		this.dependencyResolverService = new DependencyResolverService(
			appConfig,
			assetResolver,
			assetProcessingIntegration,
		);
		this.pageModuleLoaderService = new PageModuleLoaderService(appConfig);
		this.routeRenderOrchestrator = new RouteRenderOrchestrator(appConfig, assetResolver, {
			ownershipValidationService: new OwnershipValidationService(appConfig),
			assetProcessingIntegration,
			recordsShellDependencies: () => isProductionRuntime() && this.getActiveHmrManager()?.isEnabled() !== true,
		});
		this.integrationHooks =
			typeof hooks === 'function'
				? hooks({
						appConfig,
						assetResolver,
						assetProcessingIntegration,
						resolvedIntegrationDependencies,
						hooks: {},
						resolveDependencies: (components, options) => this.resolveDependencies(components, options),
						resolveDependencyPath: (componentDir, pathUrl) =>
							this.resolveDependencyPath(componentDir, pathUrl),
						createSsrScriptPreloader: (init) => this.createSsrScriptPreloader(init),
					})
				: (hooks ?? {});
	}

	private createSsrScriptPreloader(init: SsrScriptPreloaderInit): CustomElementScriptPreloader {
		const declared = this.appConfig.integrations.find((integration) => integration.name === init.integrationName);
		if (!declared?.ssrScriptPreload) {
			throw new Error(
				`[ecopages] Integration "${init.integrationName}" builds a custom-element preloader but declares no ssrScriptPreload. Declare 'own' or 'own-and-foreign' on its plugin, or do not build the preloader.`,
			);
		}

		this.ssrScriptPreloader = new CustomElementScriptPreloader({
			...init,
			integrations: this.appConfig.integrations,
			preloadScopes: requireAppRuntime(this.appConfig).customElementSsrPreloadScopes,
			importServerModule: (scriptKey) =>
				requireAppRuntime(this.appConfig).moduleLoader.importSourceModule(scriptKey),
			resolveScriptKey: (componentFile, src) => this.resolveSsrScriptKey(componentFile, src),
			onPreloadFailure: (scriptKey, error) => this.handleSsrPreloadFailure(scriptKey, error),
		});
		return this.ssrScriptPreloader;
	}

	/**
	 * Decides what a script that fails to preload costs: the overlay in development, the build in static generation.
	 *
	 * @remarks
	 * Development keeps rendering the element without server rendering (see {@link keepsLastGoodOutput}). Static
	 * generation throws, so a build cannot exit 0 with elements that lack their server output. `ecopages start` only
	 * warns: it renders at request time, where throwing would turn one broken script into a failing page.
	 *
	 * @throws In static generation, naming the script and the cause.
	 */
	private handleSsrPreloadFailure(scriptKey: string, error: unknown): void {
		if (keepsLastGoodOutput(this.appConfig)) {
			const scriptPath = requireAppRuntime(this.appConfig).sourceKeys.locate(scriptKey) ?? scriptKey;
			showAssetFailure(this.appConfig, 'script', scriptPath, error);
			return;
		}
		if (requireAppRuntime(this.appConfig).staticGenerationActive) {
			if (error instanceof MissingProductionServerModuleError) {
				throw new Error(
					`The ssr script ${scriptKey} is not in the server build. \`ecopages build\` finds ssr scripts from a string literal \`src\` beside \`ssr: true\` in a Component's dependencies; declare its \`src\` as a string literal.`,
					{ cause: error },
				);
			}
			const cause = error instanceof Error ? error.message : String(error);
			throw new Error(`Failed to preload the ssr script ${scriptKey}: ${cause}`, { cause: error });
		}
	}

	/**
	 * Assigns each `ssr: true` script of the whole Page tree to the one Integration that preloads it.
	 *
	 * @remarks
	 * The assignment is made once, over the Page, its Layouts, the Html template and the Page's dependency
	 * Components, so no Integration decides from the part of the tree its own hook sees.
	 */
	private assignPageSsrScripts(options: PageSsrScriptComponents): SsrScriptAssignment {
		return assignSsrPreloadScripts(
			[
				options.Page,
				options.Layout,
				options.HtmlTemplate,
				...(options.Layouts ?? []),
				...(options.pageDependencyComponents ?? []),
			],
			(componentFile, src) => this.resolveSsrScriptKey(componentFile, src),
			this.appConfig.integrations,
		);
	}

	/**
	 * @remarks
	 * Keyed as {@link SourceKeys.declared} keys the script's browser asset, so a sealed start imports the module the
	 * build emitted under the key it recorded for the declaration.
	 */
	private resolveSsrScriptKey(componentFile: string, src: string): string {
		const keys = requireAppRuntime(this.appConfig).sourceKeys;
		return keys.declaredScript(keys.toKey(componentFile), src);
	}

	/**
	 * Names the Integrations whose preloader evaluates an `ssr: true` script of this Page.
	 *
	 * @remarks
	 * Such an Integration takes part in the Page even when it owns none of its Components, as Lit does for an element
	 * declared on a Kita Component, so its global scripts, such as Lit's hydration support, reach the document.
	 */
	getPageSsrScriptIntegrationNames(options: PageSsrScriptComponents): string[] {
		return [...this.assignPageSsrScripts(options).keys()];
	}

	/**
	 * Evaluates the `ssr: true` scripts of the whole Page tree, each by the one preloader core assigns it to.
	 *
	 * @remarks
	 * Every Integration {@link assignPageSsrScripts} names preloads its share, including one that owns no Component
	 * the Page renders itself: a Page another Integration owns can reach it through a Component whose Integration does
	 * not preload. An assigned Integration other than this one is activated first.
	 *
	 * @returns The renderers of the assigned Integrations, which also render custom elements in the finished document.
	 */
	private async preloadPageSsrScripts(
		options: PageSsrScriptComponents,
	): Promise<ReadonlyArray<IntegrationRenderer<any>>> {
		const assignment = this.assignPageSsrScripts(options);

		return await Promise.all(
			Array.from(assignment.keys(), async (integrationName) => {
				if (integrationName === this.name) {
					await this.preloadAssignedSsrScripts(assignment);
					return this;
				}

				await ensureIntegrationRuntimeReady({ appConfig: this.appConfig, integrationName });
				const renderer = this.appConfig.integrations
					.find((entry) => entry.name === integrationName)
					?.getRenderer();
				await renderer?.preloadAssignedSsrScripts(assignment);
				return renderer ?? this;
			}),
		);
	}

	/** Server-renders the custom elements this renderer's Integration registered in a finished document. */
	async renderCustomElements(html: string): Promise<string> {
		return (await this.integrationHooks.renderCustomElements?.(html)) ?? html;
	}

	/** Whether the hooks built a custom-element preloader for this renderer. */
	get buildsSsrScriptPreloader(): boolean {
		return this.ssrScriptPreloader !== undefined;
	}

	/** Evaluates the scripts of a render-wide assignment that belong to this renderer's preloader, if it has one. */
	async preloadAssignedSsrScripts(assignment: SsrScriptAssignment | undefined): Promise<void> {
		await this.ssrScriptPreloader?.preloadAssigned(assignment);
	}

	/**
	 * Returns the HTML template component.
	 * It imports the HTML template from the specified path in the app configuration.
	 *
	 * @returns The HTML template component.
	 */
	protected async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		const htmlTemplatePath = this.appConfig.absolutePaths.htmlTemplatePath;
		const htmlTemplateKey = toRootRelativePath(this.appConfig.rootDir, htmlTemplatePath);
		invariant(
			hasServerTemplate(this.appConfig, htmlTemplatePath),
			missingHtmlTemplateMessage(htmlTemplateKey, this.appConfig.templatesExt),
		);
		try {
			const { default: HtmlTemplate } = await this.importPageFile(htmlTemplatePath);
			return HtmlTemplate as EcoComponent<HtmlTemplateProps>;
		} catch (error) {
			invariant(false, `Error importing HtmlTemplate: ${error}`, { cause: error });
		}
	}

	protected normalizeImportedPageFile<TPageModule extends EcoPageFile>(
		file: string,
		pageModule: TPageModule,
	): TPageModule {
		return this.integrationHooks.normalizePageModule?.(file, pageModule) ?? pageModule;
	}

	/**
	 * Imports the page file from the specified path.
	 *
	 * @param file - The file path to import.
	 * @returns The imported module.
	 */
	protected async importPageFile(file: string): Promise<EcoPageFile> {
		await this.integrationHooks.beforeImportPageModule?.(file);
		const pageModule = await this.pageModuleLoaderService.importPageFile(file);

		return this.normalizeImportedPageFile(file, pageModule);
	}

	/**
	 * Resolves the dependency path based on the component directory.
	 * It combines the component directory with the provided path URL.
	 *
	 * @param componentDir - The component directory path.
	 * @param pathUrl - The path URL to resolve.
	 * @returns The resolved dependency path.
	 */
	protected resolveDependencyPath(componentDir: string, pathUrl: string): string {
		return this.dependencyResolverService.resolveDependencyPath(componentDir, pathUrl);
	}

	/**
	 * Collects the dependencies of the provided components.
	 *
	 * @remarks
	 * The result holds component assets only. Core places every Integration's global scripts on the Page, this
	 * Integration's included (see {@link resolveRouteDependencies}).
	 *
	 * @param components - The components to collect dependencies from.
	 */
	protected async resolveDependencies(
		components: (EcoComponent | Partial<EcoComponent>)[],
		options?: { preparedGraph?: true },
	): Promise<ProcessedAsset[]> {
		return this.processComponentDependencies(components, options);
	}

	/**
	 * Processes component-specific dependencies.
	 *
	 * @param components - The components to collect dependencies from.
	 */
	protected async processComponentDependencies(
		components: (EcoComponent | Partial<EcoComponent>)[],
		options?: { preparedGraph?: true },
	): Promise<ProcessedAsset[]> {
		if (options?.preparedGraph) {
			return this.dependencyResolverService.processPreparedComponentDependencies(components, this.name);
		}

		return this.dependencyResolverService.processComponentDependencies(components, this.name);
	}

	getRouteHtmlFinalization(renderOptions: InternalIntegrationRendererRenderOptions<C>): RouteHtmlFinalization {
		const hmrManager = this.getActiveHmrManager();
		return buildRouteHtmlFinalization({
			devToolbarContribution: hmrManager && ((input) => hmrManager.getDevToolbarContribution(input)),
			integrationName: this.name,
			renderOptions,
			getDocumentAttributes: (options) => this.getDocumentAttributes(options),
			getHtmlDocumentContributions: (options) => this.getHtmlDocumentContributions(options),
			applyAttributesToHtmlElement: (html, attributes) => this.applyAttributesToHtmlElement(html, attributes),
		});
	}

	async transformRouteHtml(
		html: string,
		htmlContributions: HtmlDocumentContribution[] | undefined,
		renderOptions: InternalIntegrationRendererRenderOptions<C>,
	): Promise<RouteRendererBody> {
		const body = this.htmlTransformer.transform(html, {
			contributions: htmlContributions,
			pagePackage: renderOptions.pagePackage,
			hasLateContent: getRouteDelivery()?.hasLateContent,
			nonce: renderOptions.nonce,
		});
		const browserBuildId = requireAppRuntime(this.appConfig).processedAssets.browserBuildId;
		if (browserBuildId === undefined) return this.finalizeDocument(body, renderOptions);
		const documentHtml = await this.routeRenderOrchestrator.captureHtmlRender(async () =>
			this.finalizeDocument(body, renderOptions),
		);
		return stampBrowserBuildMeta(documentHtml, browserBuildId);
	}

	protected finalizeDocument(
		body: RouteRendererBody,
		renderOptions: IntegrationRendererRenderOptions<C>,
	): Promise<RouteRendererBody> | RouteRendererBody {
		return this.integrationHooks.finalizeDocument?.(body, renderOptions) ?? body;
	}

	async resolveRouteRenderInputs(
		routeOptions: RouteRendererOptions,
		options?: { skipMetadata?: boolean },
	): Promise<RouteRenderOrchestratorResolvedInputs> {
		const resolvedPageModule = await this.pageModuleLoaderService.resolvePageModule({
			file: routeOptions.file,
			pageModule: routeOptions.pageModule,
			importPageFileFn: (targetFile) => this.importRouteModule(targetFile),
		});
		const { Page, integrationSpecificProps, module: pageModule } = resolvedPageModule;
		const HtmlTemplate = await this.getHtmlTemplate();
		const Layouts = resolvePageLayoutComponents(Page.config?.layouts);
		const Layout = resolveInnermostPageLayout(Layouts);
		const { props, metadata } = await this.pageModuleLoaderService.resolvePageData({
			pageModule: resolvedPageModule,
			routeOptions,
			skipMetadata: options?.skipMetadata,
		});

		return {
			Page,
			pageModule,
			HtmlTemplate: HtmlTemplate as EcoComponent<HtmlTemplateProps>,
			Layouts,
			Layout,
			layoutEntries: Page.config?.layoutEntries,
			props,
			metadata,
			integrationSpecificProps,
		};
	}

	async resolvePageDependencyContribution(input: {
		nodes: ReadonlyArray<PreparedComponentGraphNode>;
		ownerFile: string;
	}): Promise<PageBrowserGraphContribution | undefined> {
		if (input.nodes.length === 0) {
			return undefined;
		}

		return {
			assets: await this.processComponentDependencies(
				input.nodes.map((node) => node.component),
				{ preparedGraph: true },
			),
			watchPaths: collectComponentGraphWatchPaths(input.nodes, requireAppRuntime(this.appConfig).sourceKeys, [
				input.ownerFile,
			]),
		};
	}

	async resolvePageDependenciesForRoute(
		context: PageBrowserGraphContributionContext,
	): Promise<ResolvedPageDependencies | undefined> {
		return resolvePageDependenciesFromContext(context, this.name);
	}

	/**
	 * Resolves a route's component assets.
	 *
	 * @remarks `declarationOrder` returns them in the order the asset ledger records them, for a recorded shell.
	 */
	async resolveRouteDependencies(input: {
		components: (EcoComponent | Partial<EcoComponent>)[];
		declarationOrder?: boolean;
	}): Promise<{ resolvedDependencies: ProcessedAsset[] }> {
		return {
			resolvedDependencies: input.declarationOrder
				? await this.dependencyResolverService.processPreparedComponentDependencies(
						input.components,
						this.name,
						true,
					)
				: await this.resolveDependencies(input.components, { preparedGraph: true }),
		};
	}

	/**
	 * Holds the lazy client entries of a route's shell components for the page client build.
	 *
	 * @remarks
	 * Processing the shell holds them as a side effect; a shell read from the asset ledger is not processed, so its
	 * lazy entries are collected here.
	 */
	prepareRouteLazyDependencies(components: (EcoComponent | Partial<EcoComponent>)[]): void {
		this.dependencyResolverService.prepareLazyClientDependencies(components, this.name);
	}

	async renderRouteBody(renderOptions: InternalIntegrationRendererRenderOptions<C>): Promise<RouteRendererBody> {
		return this.render(renderOptions);
	}

	/**
	 * Prepares the render options for the integration renderer.
	 * It imports the page file, collects dependencies, and prepares the render options.
	 *
	 * @param options - The route renderer options.
	 * @param planned - The preparation the production build planned for this route, which skips its data hooks.
	 * @returns The prepared render options.
	 */
	protected async prepareRenderOptions(
		options: RouteRendererOptions,
		planned?: PlannedRoutePreparation,
	): Promise<InternalIntegrationRendererRenderOptions<C>> {
		const renderOptions = await this.routeRenderOrchestrator.prepareRenderOptions(options, this, planned);
		invariant(renderOptions.pagePackage !== undefined, 'Expected render preparation to produce a page package');
		return renderOptions;
	}

	/**
	 * Executes the integration renderer with the provided options.
	 *
	 * Execution flow:
	 * 1. Build normalized render options (`prepareRenderOptions`).
	 * 2. Render the route body once.
	 * 3. Optionally apply document attributes for integration-owned document boundaries.
	 * 4. Run HTML transformer with final dependency set.
	 *
	 * Stream-safety note: the first render result is normalized to a string once,
	 * then the pipeline continues with that immutable HTML value to avoid disturbed
	 * response-body errors.
	 *
	 * @param options Route renderer options.
	 * @param planned The preparation `planProductionRoutes` returned for this route, which static export passes so
	 * the route's data hooks run once per build. A remote render ignores it.
	 * @param explicitView Set when `options` renders an explicit view, which the page cache never stores.
	 * @returns Rendered route body plus effective cache strategy.
	 */
	public async execute(
		options: RouteRendererOptions,
		planned?: PlannedRoutePreparation,
		explicitView?: Pick<ExplicitViewRenderContext, 'usesCacheStrategy'>,
	): Promise<RouteRenderResult> {
		await this.ensureIntegrationRuntimeActivated();
		const remoteResult = await this.renderRemote(options);
		if (remoteResult) {
			if (this.recordsStaticRenders()) this.recordStaticComponentRenders(options.file, null);
			return remoteResult;
		}

		return this.runInRenderSession(async (session) => {
			const renderOptions = await this.prepareRenderOptions(options, planned);
			const renderState = getComponentRenderContext<RouteRenderContextState>()?.renderState;
			if (renderState) {
				renderState.pageClientPlan = renderOptions.pageClientPlan;
				renderState.preparedGraphComponents = renderOptions.preparedGraphComponents;
			}
			const delivery = this.createRouteDelivery(options, renderOptions, explicitView);
			session.delivery = delivery;
			try {
				const result = await this.routeRenderOrchestrator.executePrepared(renderOptions, this);
				delivery.assertNotAbandoned();
				delivery.assertNoFailedBoundaries();
				if (!result.streamed) delivery.finish();
				if (session.staticRenders) this.recordStaticComponentRenders(options.file, session.staticRenders);
				return result;
			} catch (error) {
				delivery.abandon(error);
				throw error;
			}
		});
	}

	/**
	 * Decides how one route render delivers content that is not ready with its markup.
	 *
	 * @remarks
	 * A failed boundary fails a build and a render whose result is cached, here or by whoever receives it;
	 * any other render logs it and serves the fallback. A disconnect aborts only a render that is made for one client:
	 * another request can wait for the result of a cached one.
	 *
	 * @throws When a Page whose HTML is stored is given a nonce, or the nonce is not valid.
	 */
	private createRouteDelivery(
		options: RouteRendererOptions,
		renderOptions: InternalIntegrationRendererRenderOptions<C>,
		explicitView: Pick<ExplicitViewRenderContext, 'usesCacheStrategy'> | undefined,
	): RouteDelivery {
		const { staticGenerationActive } = requireAppRuntime(this.appConfig);
		const cacheStrategy = renderOptions.cacheStrategy ?? this.appConfig.cache?.defaultStrategy ?? 'static';
		const pageName = toRootRelativePath(this.appConfig.rootDir, options.file);
		const isStored = staticGenerationActive || (!explicitView && !isDynamicPage(renderOptions.Page));
		if (options.nonce !== undefined && isStored) {
			throw new Error(
				`[ecopages] ${pageName} was given a CSP nonce, but its HTML is stored and would repeat the nonce. Set no nonce, or serve it per request: a Page with cache: 'dynamic', a view from a route handler.`,
			);
		}
		const isCacheable = cacheStrategy !== 'dynamic';
		const isShared = staticGenerationActive || (isCacheable && !explicitView);
		return new RouteDelivery({
			pageName,
			documentId: createDocumentId(pageName, options, explicitView !== undefined),
			nonce: options.nonce,
			streams: this.streamsPage(renderOptions.Page, options.request),
			rejectsFailedBoundaries: isShared || (isCacheable && explicitView?.usesCacheStrategy === true),
			clientSignal: isShared ? undefined : options.signal,
		});
	}

	/**
	 * Whether a Page is sent in parts to a request that can take it: not to a `HEAD`, whose body nobody reads, not to
	 * one with {@link FINISHED_HTML_HEADER}, and not while the development server runs, which checks and stamps the
	 * whole document.
	 */
	private streamsPage(Page: Partial<EcoPageComponent<unknown>>, request: Request | undefined): boolean {
		return Page.stream === true && canTakeStream(request) && this.getActiveHmrManager()?.isEnabled() !== true;
	}

	/** Whether renders collect the Components they show as static HTML: only while HMR runs, which reads them. */
	private recordsStaticRenders(): boolean {
		return requireAppRuntime(this.appConfig).build?.hmr?.isEnabled() === true;
	}

	/**
	 * Records the Components a render of the route or view at `file` showed as static HTML, with their files located
	 * ({@link SourceKeys.locate}), or `null` when it rendered in another thread, where planning reads them
	 * (`StaticComponentRenders`).
	 *
	 * @remarks
	 * A Component of a package this process never compiled has no file here, and no edit reaches it.
	 */
	private recordStaticComponentRenders(
		file: string,
		renders: ReadonlyMap<string, StaticComponentRender> | null,
	): void {
		const { sourceKeys } = requireAppRuntime(this.appConfig);
		requireBuildRuntime(this.appConfig).staticComponentRenders.record(
			file,
			renders &&
				[...renders.values()].map((render) => ({
					integrationName: render.integrationName,
					componentFile: render.componentFile && sourceKeys.locate(render.componentFile),
				})),
		);
	}

	protected async renderRemote(_options: RouteRendererOptions): Promise<RouteRenderResult | undefined> {
		return this.integrationHooks.renderRemote?.(_options);
	}

	/** Renders the partial's own Component graph and collects its browser Dependencies. */
	async renderExplicitPartial<P>(
		view: EcoComponent<P>,
		props: P,
		ctx: ExplicitViewRenderContext,
	): Promise<PartialData> {
		await this.ensureIntegrationRuntimeActivated();
		const session = createRenderSession(this.recordsStaticRenders());
		const delivery = new RouteDelivery({
			pageName: toRootRelativePath(this.appConfig.rootDir, this.resolveExplicitViewFile(view, ctx)),
			documentId: randomUUID().slice(0, 8),
			streams: false,
			rejectsFailedBoundaries: false,
			nonce: ctx.nonce,
			clientSignal: ctx.request?.signal,
		});
		session.delivery = delivery;
		const { graph, dependencyComponents, clientPlan: plan } = this.preparePartialGraph(view);
		const rendererCache = session.rendererCache as BaseIntegrationContext['rendererCache'];
		const { value } = await runWithComponentRenderContext(
			{
				currentIntegration: this.name,
				wrapContent: this.integrationHooks.wrapContent,
				renderState: {
					pageClientPlan: plan,
					preparedGraphComponents: collectPreparedGraphComponents(graph),
					session,
				},
			},
			async () => {
				const dependencies = await this.resolveDependencies(dependencyComponents, { preparedGraph: true });
				const lazyAssets =
					plan.lazyConfigs.length > 0 ? await this.buildPageClientBrowserAssets(plan) : undefined;
				const componentInstanceId = view.config?.island ? `${delivery.createRenderId()}_n_1` : undefined;
				const assigned = await this.preloadPageSsrScripts({ pageDependencyComponents: dependencyComponents });
				delivery.customElementRenderers = assigned;
				const rendered = await this.renderComponentWithForeignChildren({
					component: view as EcoComponent,
					props: (props ?? {}) as Record<string, unknown>,
					isPartialRoot: true,
					integrationContext: {
						rendererCache,
						...(componentInstanceId ? { componentInstanceId } : {}),
					},
				});
				delivery.assertNotAbandoned();
				if (session.staticRenders) {
					this.recordStaticComponentRenders(this.resolveExplicitViewFile(view, ctx), session.staticRenders);
				}
				const stamped =
					rendered.canAttachAttributes && rendered.rootAttributes
						? applyAttributesToFirstElement(rendered.html, rendered.rootAttributes)
						: rendered.html;
				const html = await renderCustomElementsWith(assigned, stamped);
				const hasRuntime = plan.islandEntries.length > 0 || plan.lazyClientEntries.length > 0;
				const browser = lazyAssets ?? (hasRuntime ? await this.buildPageClientBrowserAssets(plan) : undefined);
				const integrationNames = [...plan.integrationNames, ...assigned.map(({ name }) => name)];
				const globalAssets = collectPageIntegrationDependencies(this.appConfig, integrationNames, this.name);
				return this.htmlTransformer.buildPartialData(
					html,
					[...globalAssets, ...dependencies, ...(browser?.processedAssets ?? [])],
					ctx.nonce,
				);
			},
		).catch((error: unknown) => {
			delivery.abandon(error);
			throw error;
		});
		delivery.finish();
		return value;
	}

	/** Renders a full document, or a partial with an inert asset manifest. */
	async renderExplicitView<P>(view: EcoComponent<P>, props: P, ctx: ExplicitViewRenderContext): Promise<Response> {
		if (ctx.partial) {
			const partial = await this.renderExplicitPartial(view, props, ctx);
			return this.createHtmlResponse(this.htmlTransformer.formatPartialHtml(partial), ctx);
		}

		const result = await this.executeExplicitView(view, props, ctx);
		const response = this.createHtmlResponse(result.body as BodyInit, ctx);
		if (ctx.usesCacheStrategy) {
			const { enabled, defaultStrategy = 'static' } = this.appConfig.cache ?? {};
			const strategy = enabled === false ? 'disabled' : (result.cacheStrategy ?? defaultStrategy);
			for (const [name, value] of Object.entries(getPageCacheHeaders(strategy)))
				response.headers.set(name, value);
		}
		if ((view as Partial<EcoPageComponent<unknown>>).stream) addVaryField(response.headers, FINISHED_HTML_HEADER);
		return response;
	}

	/**
	 * The file an explicit view renders as: the one the caller names, its identity file, or a synthetic key for a view
	 * without one.
	 *
	 * @remarks
	 * A view of a package this process never compiled, as in `ecopages start`, has no file here
	 * ({@link SourceKeys.locate}), so it renders as its source key, the name the build gave it.
	 */
	private resolveExplicitViewFile<P>(view: EcoComponent<P>, ctx: { file?: string }): string {
		const identity = getComponentIdentity(view);
		if (ctx.file) return ctx.file;
		if (!identity?.file) return getSyntheticExplicitViewKey(this.name, view);
		return requireAppRuntime(this.appConfig).sourceKeys.locate(identity.file) ?? identity.file;
	}

	/**
	 * Renders one explicit view as a full document and returns the route result.
	 *
	 * @remarks
	 * `file` is the view's identity file, or a stable synthetic key when the view has
	 * none. `props` are the view's final props: its `props` hook is the caller's
	 * to run, so it is not run here.
	 */
	async executeExplicitView<P>(
		view: EcoComponent<P>,
		props: P,
		ctx: Omit<ExplicitViewRenderContext, 'partial'> = {},
	): Promise<RouteRenderResult> {
		return this.execute(
			{
				file: this.resolveExplicitViewFile(view, ctx),
				pageModule: { default: view },
				params: ctx.params,
				query: ctx.query,
				locals: ctx.locals,
				request: ctx.request,
				signal: ctx.request?.signal,
				nonce: ctx.nonce,
				props: (props ?? {}) as Record<string, unknown>,
				skipPropsHook: true,
			},
			undefined,
			{ usesCacheStrategy: ctx.usesCacheStrategy },
		);
	}

	/**
	 * Returns document-level attributes to stamp onto the rendered `<html>` tag.
	 *
	 * Integrations can override this to expose explicit document ownership or
	 * other runtime coordination markers without relying on script sniffing.
	 */
	protected getDocumentAttributes(
		renderOptions: IntegrationRendererRenderOptions<C>,
	): Record<string, string> | undefined {
		return this.integrationHooks.documentAttributes?.(renderOptions);
	}

	protected applyAttributesToHtmlElement(html: string, attributes: Record<string, string>): string {
		return this.htmlTransformer.applyAttributesToHtmlElement(html, attributes);
	}

	/**
	 * Returns declarative HTML fragments that core should inject into the final document.
	 *
	 * @remarks
	 * Integrations may contribute document markup here, but core retains ownership
	 * of the final HTML rewrite pipeline and placement semantics. This is the
	 * supported document-markup extension point for integrations instead of custom
	 * response finalization logic.
	 */
	protected getHtmlDocumentContributions(
		context: HtmlDocumentContributionContext<C>,
	): HtmlDocumentContribution[] | undefined {
		return this.integrationHooks.documentContributions?.(context);
	}

	/**
	 * Renders the route, wrapping a failure as `Error rendering page`.
	 * Integrations can add preparation and final HTML hooks around core composition.
	 */
	async render(options: IntegrationRendererRenderOptions<C>): Promise<RouteRendererBody> {
		const renderRoute = () => this.renderRouteDocument(options);
		try {
			const assignedRenderers = await this.preloadPageSsrScripts(options);
			const delivery = getRouteDelivery();
			if (delivery) delivery.customElementRenderers = assignedRenderers;
			const body = await (this.integrationHooks.renderRoute?.(options, renderRoute) ?? renderRoute());
			return await this.renderAssignedCustomElements(body, assignedRenderers);
		} catch (error) {
			throw toPageRenderError(error);
		}
	}

	/**
	 * Passes a finished string document through the renderers that were assigned `ssr: true` scripts, so the custom
	 * elements they registered are server-rendered in markup another Integration produced.
	 *
	 * @remarks
	 * A Page with no assigned script has no renderer here and pays nothing. Any other body is returned as it is.
	 */
	private async renderAssignedCustomElements(
		body: RouteRendererBody,
		renderers: ReadonlyArray<IntegrationRenderer<any>>,
	): Promise<RouteRendererBody> {
		if (typeof body !== 'string') {
			return body;
		}

		return renderCustomElementsWith(renderers, body);
	}

	/**
	 * Renders the route document through the shared document shell.
	 *
	 * @remarks
	 * A subclass with its own document model overrides this rather than `render()`,
	 * so its errors still go through core's wrap.
	 */
	protected async renderRouteDocument(options: IntegrationRendererRenderOptions<C>): Promise<RouteRendererBody> {
		const internalOptions = options as InternalIntegrationRendererRenderOptions<C>;
		await this.beforeRender(options);
		const documentShellProps = this.integrationHooks.documentShellProps?.(options);
		return await this.renderPageWithDocumentShell({
			page: {
				component: options.Page,
				props: {
					...options.props,
					params: options.params ?? {},
					query: options.query ?? {},
				},
			},
			layouts: resolveRenderLayouts(options, {
				layout: options.Layout,
				layoutEntries: options.layoutEntries,
				params: options.params,
				query: options.query,
				locals: options.locals,
			}),
			htmlTemplate: options.HtmlTemplate,
			metadata: options.metadata,
			pageProps: documentShellProps?.pageProps ?? options.pageProps ?? options.props ?? {},
			foreignChildRoots: internalOptions.pageDependencyComponents,
			transformDocumentHtml: (html) => this.transformDocumentHtml(html),
		});
	}

	protected async beforeRender(options: IntegrationRendererRenderOptions<C>): Promise<void> {
		await this.integrationHooks.beforeRender?.(options);
	}

	protected transformDocumentHtml(html: string): string {
		return this.integrationHooks.transformDocumentHtml?.(html) ?? html;
	}

	/**
	 * Renders one component under this integration's foreign-child runtime and resolves
	 * any nested foreign children captured during that render.
	 *
	 * Without this wrapper, a component tree with foreign-owned descendants would
	 * render them with no active foreign-child runtime, which bypasses the owning
	 * renderer's nested foreign-child handoff.
	 */
	async renderComponentWithForeignChildren(input: InternalComponentRenderInput): Promise<ComponentRenderResult> {
		assertComponentInPreparedGraph(
			input.component,
			getComponentRenderContext<RouteRenderContextState>()?.renderState?.preparedGraphComponents,
		);
		this.assertIslandSupport(input.component);
		return await executeComponentRender({
			currentIntegrationName: this.name,
			wrapContent: this.integrationHooks.wrapContent,
			input,
			renderComponent: (renderInput) => this.renderComponent(renderInput),
			hasForeignChildDescendants: (component, foreignChildRoots) =>
				this.hasForeignChildDescendants(component, foreignChildRoots),
			createForeignChildRuntime: ({ renderInput, rendererCache }) =>
				this.createForeignChildRuntime({
					renderInput,
					rendererCache: rendererCache as Map<string, IntegrationRenderer<any>>,
				}),
			getOwningRenderer: (integrationName, rendererCache) =>
				this.resolveOwningRenderer(integrationName, rendererCache),
		});
	}

	/**
	 * Returns the renderer that owns `integrationName`, reusing `rendererCache`
	 * for the current render.
	 */
	protected resolveOwningRenderer(
		integrationName: string,
		rendererCache: Map<string, ForeignSubtreeExecutionOwningRenderer>,
	): Promise<ForeignSubtreeExecutionOwningRenderer> {
		return resolveOwningIntegrationRenderer({
			appConfig: this.appConfig,
			currentIntegrationName: this.name,
			currentRenderer: this,
			integrationName,
			cache: rendererCache,
		});
	}

	/**
	 * Returns the queued foreign-subtree state this renderer keeps on `input`, or
	 * `undefined` when nothing was queued for it.
	 */
	protected getQueuedForeignSubtreeContext<
		TContext extends QueuedForeignSubtreeResolutionContext = QueuedForeignSubtreeResolutionContext,
	>(input: ComponentRenderInput): TContext | undefined {
		return getQueuedRuntimeContext<TContext>(input, getForeignSubtreeResolutionContextKey(this.name));
	}

	/**
	 * Replaces the foreign-subtree tokens queued while rendering `html` with the
	 * HTML each owning renderer produces.
	 *
	 * @remarks
	 * `renderQueuedChildren` renders a subtree's children inside this renderer
	 * before the owning renderer renders the subtree around them.
	 */
	protected resolveQueuedForeignSubtrees<TContext extends QueuedForeignSubtreeResolutionContext>(
		html: string,
		runtimeContext: TContext | undefined,
		renderQueuedChildren: RenderQueuedForeignSubtreeChildren<TContext>,
	): Promise<string> {
		return resolveQueuedHtml({
			currentIntegrationName: this.name,
			html,
			runtimeContext,
			renderQueuedChildren,
			getOwningRenderer: (integrationName, rendererCache) =>
				this.resolveOwningRenderer(integrationName, rendererCache),
		});
	}

	/**
	 * Stamps `result` as an Island Host when the component itself ships a client script, and puts the lazy trigger on
	 * the markup of a component that did not do so while it rendered.
	 *
	 * @remarks The Page and Layouts of a composed Page each hold their own trigger. Reads the component's own declarations, excluding Foreign Children: a component without
	 * scripts that wraps an island is not an island itself. Components without `dependencies` are never stamped.
	 */
	protected finalizeIslandComponentRender(
		input: InternalComponentRenderInput,
		result: ComponentRenderResult,
	): ComponentRenderResult {
		const shipsScript =
			input.component.config?.dependencies !== undefined &&
			this.dependencyResolverService.componentShipsScript(input.component, this.name);
		const holdsTrigger = input.composes !== undefined || isFactoryComponent(input.component);
		const html = holdsTrigger ? result.html : finalizeComponentMarkup(input.component, result.html);
		return stampIslandHost(input, { ...result, html }, shipsScript);
	}

	/**
	 * @remarks
	 * The active plan is the page owner's, but it answers for any renderer: a nested renderer of
	 * another Integration asks it about its own Integration, so a React leaf under a Kita page has no
	 * foreign children. A component the plan did not walk gets a plan built for it.
	 */
	protected hasForeignChildDescendants(
		component: EcoComponent,
		foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>,
	): boolean {
		const activePlan = getComponentRenderContext<RouteRenderContextState>()?.renderState?.pageClientPlan;
		if (activePlan && planCoversComponents(activePlan, component, foreignChildRoots)) {
			return planHasForeignChildDescendants(activePlan, component, this.name, foreignChildRoots);
		}

		const plan = collectPageClientPlan(
			[component, ...(foreignChildRoots ?? [])].map((root) => ({ component: root })),
			this.name,
		);
		return planHasForeignChildDescendants(plan, component, this.name, foreignChildRoots);
	}

	/**
	 * Builds the island and lazy-entry browser assets of a Page this renderer owns, for every Integration with islands
	 * on it.
	 *
	 * @remarks
	 * The planning and merging live in `ownership-graph/page-client-browser-assets.ts`; this method
	 * supplies what only the renderer has: the owning renderers of other Integrations and its asset service.
	 * Entries the app-wide browser build recorded are linked instead of built.
	 */
	async buildPageClientBrowserAssets(plan: PageClientPlan): Promise<PageClientBrowserAssets> {
		const prebuilt = await this.buildPrebuiltPageClientBrowserAssets(plan);
		if (prebuilt) return prebuilt;

		const rendererCache = (getComponentRenderContext<RouteRenderContextState>()?.renderState?.session
			?.rendererCache ?? new Map<string, ForeignSubtreeExecutionOwningRenderer>()) as Map<
			string,
			ForeignSubtreeExecutionOwningRenderer
		>;
		return buildPageClientBrowserAssets({
			plan,
			integrationName: this.name,
			resolveIslandAssetsBuilder: async (integrationName) => {
				if (integrationName === this.name) return this.integrationHooks.buildIslandClientAssets;
				const owning = await this.resolveOwningRenderer(integrationName, rendererCache);
				return owning instanceof IntegrationRenderer
					? owning.integrationHooks.buildIslandClientAssets
					: undefined;
			},
			processLazyEntries: (entries) =>
				this.assetResolver.processDependencies(entries, this.getAssetProcessingIntegration()),
			applyPendingLazyTriggers: (assets, configs) =>
				this.dependencyResolverService.applyPendingLazyTriggers(assets, configs),
		});
	}

	/**
	 * Resolves the page's island and lazy entries to the outputs the app-wide browser build recorded.
	 *
	 * @remarks
	 * Returns nothing outside a production build or start, or when a bundleable entry is not recorded, so the
	 * Integration builds the entries itself through asset processing, which fails once `ecopages start` sealed
	 * the ledger. Entries the app-wide build does not bundle are processed on their own.
	 */
	private async buildPrebuiltPageClientBrowserAssets(
		plan: PageClientPlan,
	): Promise<PageClientBrowserAssets | undefined> {
		const ledger = requireAppRuntime(this.appConfig).processedAssets;
		if (!ledger.hasBrowserBuild) return undefined;

		const recordedAssets: ProcessedAsset[] = [];
		const unbundledGroups = new Map<string, PageClientBuildEntry['dependency'][]>();
		for (const { dependency, integrationName } of await this.collectAppBrowserClientBuildEntries(plan)) {
			if (!isBundleableScript(dependency)) {
				unbundledGroups.set(integrationName, [...(unbundledGroups.get(integrationName) ?? []), dependency]);
				continue;
			}
			const recorded = ledger.lookup(dependency);
			if (!recorded) return undefined;
			recordedAssets.push(recorded);
		}

		const unbundledAssets = (
			await Promise.all(
				[...unbundledGroups].map(([integrationName, dependencies]) =>
					this.assetResolver.processDependencies(
						dependencies,
						this.getAssetProcessingIntegration(integrationName),
					),
				),
			)
		).flat();
		const processedAssets = [...recordedAssets, ...unbundledAssets];
		return {
			processedAssets,
			lazyTriggers: this.dependencyResolverService.applyPendingLazyTriggers(processedAssets, plan.lazyConfigs),
		};
	}

	private async collectAppBrowserClientBuildEntries(
		plan: PageClientPlan,
	): Promise<Array<PageClientBuildEntry & { integrationName: string }>> {
		const entries: Array<PageClientBuildEntry & { integrationName: string }> = [];
		const ownEntries = await this.integrationHooks.collectAppBrowserClientBuildEntries?.(plan);
		if (ownEntries) {
			entries.push(...ownEntries.map((entry) => ({ ...entry, integrationName: this.name })));
		}

		const rendererCache = new Map<string, ForeignSubtreeExecutionOwningRenderer>();
		for (const integrationName of uniqueIslandIntegrationNames(plan)) {
			if (integrationName === this.name) continue;
			const owning = await this.resolveOwningRenderer(integrationName, rendererCache);
			if (!(owning instanceof IntegrationRenderer)) continue;
			const contributed = await owning.integrationHooks.collectAppBrowserClientBuildEntries?.(plan);
			if (contributed) {
				entries.push(...contributed.map((entry) => ({ ...entry, integrationName: owning.name })));
			}
		}

		entries.push(...plan.lazyClientEntries.map((dependency) => ({ dependency, integrationName: this.name })));
		return entries;
	}

	private prepareGraphLazyClientDependencies(graph: PreparedComponentGraph): void {
		const componentsByIntegration = new Map<string, EcoComponent[]>();
		for (const node of graph.nodes) {
			const components = componentsByIntegration.get(node.integrationName) ?? [];
			components.push(node.component);
			componentsByIntegration.set(node.integrationName, components);
		}

		for (const [integrationName, components] of componentsByIntegration) {
			this.dependencyResolverService.prepareLazyClientDependencies(components, integrationName);
		}
	}

	/**
	 * Render a single component and return structured output for orchestration paths.
	 *
	 * @remarks
	 * Core serializes string components and resolves queued foreign children.
	 * Framework integrations override this only when their component output needs
	 * framework-specific rendering or hydration metadata.
	 */
	async renderComponent(input: ComponentRenderInput): Promise<ComponentRenderResult> {
		return recordStaticRender(input, await this.renderComponentOutput(input));
	}

	private async renderComponentOutput(componentInput: ComponentRenderInput): Promise<ComponentRenderResult> {
		const routeDelivery = getRouteDelivery();
		const delivery = routeDelivery?.createRenderDelivery();
		const input: InternalComponentRenderInput = delivery ? { ...componentInput, delivery } : componentInput;

		const streamHook = this.integrationHooks.streamComponent;
		if (streamHook && delivery && routeDelivery?.streams && input.documentPart) {
			return this.renderStreamedComponent(input, streamHook, delivery, routeDelivery);
		}

		const renderHook = this.integrationHooks.renderComponent;
		if (renderHook) {
			const resolvedRender = await this.resolveQueuedForeignChildren(input, await renderHook(input));
			return this.finalizeIslandComponentRender(input, resolvedRender);
		}

		if (typeof input.component !== 'function') {
			throw new TypeError(`${this.name} renderer expected a callable component.`);
		}
		return this.renderStringComponentWithQueuedForeignSubtrees(
			input,
			input.component as EcoFunctionComponent<Record<string, unknown>, EcoPagesElement>,
		);
	}

	/**
	 * Renders the shell of a streaming render and keeps its late frames on the route's delivery.
	 *
	 * @remarks
	 * The frames are read after this render returned, by the response, so they are produced and completed in a
	 * snapshot of the render's async context: a Foreign Child in late content still queues on this render.
	 */
	private async renderStreamedComponent(
		input: ComponentRenderInput,
		streamHook: NonNullable<IntegrationRendererHooks['streamComponent']>,
		delivery: RenderDelivery,
		routeDelivery: RouteDelivery,
	): Promise<ComponentRenderResult & { lateStream: LateStream }> {
		const inRenderContext = AsyncLocalStorage.snapshot();
		const { shell, frames, ...result } = await streamHook(input, delivery);
		const render = await this.resolveQueuedForeignChildren(input, { ...result, html: shell });
		const lateStream = routeDelivery.addLateStream(
			{
				[Symbol.asyncIterator]() {
					const iterator = inRenderContext(() => frames[Symbol.asyncIterator]());
					return {
						next: () => inRenderContext(() => iterator.next()),
						return: async () =>
							(await inRenderContext(() => iterator.return?.())) ?? { done: true, value: undefined },
					};
				},
			},
			(html) =>
				inRenderContext(async () => {
					const resolved = await this.resolveQueuedForeignChildren(input, { ...result, html });
					return renderCustomElementsWith(routeDelivery.customElementRenderers, resolved.html);
				}),
		);
		return { ...this.finalizeIslandComponentRender(input, render), lateStream };
	}

	/**
	 * Collects declarative Page Browser Graph contributions for one Page.
	 *
	 * @remarks
	 * Integrations may describe page-scoped browser requirements here, while core
	 * retains ownership of dependency processing and final graph assembly. This is
	 * the supported page-browser extension point for integrations.
	 *
	 * @param context - The route file path and already imported page module.
	 * @returns The declared dependencies and watch paths, with the declaration's components and bundled scripts
	 * processed into `assets`.
	 */
	async collectPageBrowserGraphContribution(
		context: PageBrowserGraphContributionContext,
	): Promise<PageBrowserGraphContribution | undefined> {
		const declaration = await this.integrationHooks.collectPageBrowserGraphContribution?.(context);
		if (!declaration) return undefined;
		const { components, bundledScripts, dependencies, watchPaths } = declaration;
		const componentAssets = components?.length ? await this.processComponentDependencies([...components]) : [];
		const scriptAssets = bundledScripts?.length
			? await this.assetResolver.processDependencies(bundledScripts, this.getAssetProcessingIntegration())
			: [];
		const assets = [...componentAssets, ...scriptAssets];
		return { dependencies, watchPaths, ...(assets.length > 0 ? { assets } : {}) };
	}

	private isolatesIsland(input: ForeignChildInterceptionInput, render: ComponentRenderInput): boolean {
		const { component } = input;
		if (!component.config?.island || component === render.component) return false;
		this.assertIslandSupport(component);
		return this.integrationHooks.isolatesIsland?.(input, render) ?? false;
	}

	/** @throws When a Component of this Integration declares itself an Island and the Integration has none. */
	private assertIslandSupport(component: EcoComponent): void {
		if (!component.config?.island || this.integrationHooks.isolatesIsland) return;
		if (getComponentOwner(component, this.name) !== this.name) return;
		throw new Error(
			`[ecopages] ${getComponentIdentity(component)?.file ?? 'A component'} declares "island", and a ${this.name} component cannot be one. Remove the option, or write the component with an Integration that supports islands, such as React or Solid.`,
		);
	}

	/**
	 * Creates the per-render foreign-child runtime adopted by the shared component
	 * render context.
	 *
	 * The default runtime queues delegated foreign subtrees inside the owning
	 * renderer so string and markup renderers do not need to re-declare the same
	 * handoff boilerplate. Override only when a renderer needs custom runtime
	 * context or a different foreign-child execution strategy.
	 */
	protected createForeignChildRuntime(options: {
		renderInput: ComponentRenderInput;
		rendererCache: Map<string, IntegrationRenderer<any>>;
	}): ForeignChildRuntime {
		const runtime = createQueuedRuntime({
			renderInput: options.renderInput,
			rendererCache: options.rendererCache,
			integrationName: this.name,
			renderId: getRouteDelivery()?.createRenderId(),
			isolatesIsland: (input) => this.isolatesIsland(input, options.renderInput),
		});
		const normalizeForeignChildProps = this.integrationHooks.normalizeForeignChildProps;
		if (!normalizeForeignChildProps) {
			return runtime;
		}

		return {
			interceptForeignChild: (input) => {
				const props = normalizeForeignChildProps(input);
				return isThenable<Record<string, unknown>>(props)
					? Promise.resolve(props).then((settledProps) =>
							runtime.interceptForeignChild({ ...input, props: settledProps }),
						)
					: runtime.interceptForeignChild({ ...input, props });
			},
		};
	}
}

/**
 * A Component that puts its lazy trigger on its own output, as those of the `eco` factories do, for a Page such as an
 * MDX one, whose markup is not alone in the render that composes it with its Layouts.
 */
function withOwnTrigger(component: EcoComponent): EcoComponent {
	if (typeof component !== 'function' || isFactoryComponent(component)) return component;
	if (!getResolvedLazyTriggers(component.config)?.length) return component;
	const render = component as (props: Record<string, unknown>) => unknown;
	return Object.assign(
		(props: Record<string, unknown>) => finalizeComponentRender(component, render(props)),
		component,
	) as EcoComponent;
}

/**
 * Names the document of a route from the file and params it renders, from the query of the request it answers, and for a
 * view from the path too, since several handlers can render one view.
 *
 * @remarks
 * A URL has the same id on every render. Only a render made for one request has a request, so the HTML of a Page that is
 * stored takes no part of a query. A fragment has no route of its own: the
 * browser can add the same one several times, so it gets a random id instead.
 */
function createDocumentId(pageName: string, options: RouteRendererOptions, isExplicitView: boolean): string {
	const url = options.request && new URL(options.request.url);
	const pathname = isExplicitView && url ? url.pathname : '';
	return contentHash(JSON.stringify([pageName, options.params ?? {}, pathname, url?.search ?? '']), 8);
}

/** Passes `html` through each renderer, so the custom elements they registered are server-rendered in it. */
async function renderCustomElementsWith(
	renderers: ReadonlyArray<{ renderCustomElements(html: string): Promise<string> }>,
	html: string,
): Promise<string> {
	let completed = html;
	for (const renderer of renderers) completed = await renderer.renderCustomElements(completed);
	return completed;
}

/**
 * Creates a renderer class from the optional Integration hook surface.
 *
 * @remarks
 * Integrations that only need the documented hooks can use this factory and
 * avoid subclassing `IntegrationRenderer`.
 */
export function createIntegrationRenderer<C = EcoPagesElement>(
	name: string,
	hooks: IntegrationRendererHooks | IntegrationRendererHookFactory = {},
): new (options: IntegrationRendererOptions) => IntegrationRenderer<C> & { name: string } {
	return class HookedIntegrationRenderer extends IntegrationRenderer<C> {
		name = name;

		constructor(options: IntegrationRendererOptions) {
			const rendererHooks = (factoryOptions: IntegrationRendererHookFactoryOptions) => {
				const configuredHooks =
					typeof hooks === 'function'
						? hooks({
								...factoryOptions,
								hooks: typeof options.hooks === 'function' ? {} : (options.hooks ?? {}),
							})
						: hooks;
				const instanceHooks =
					typeof options.hooks === 'function'
						? options.hooks({ ...factoryOptions, hooks: configuredHooks ?? {} })
						: options.hooks;

				return { ...configuredHooks, ...instanceHooks };
			};
			super({ ...options, hooks: rendererHooks });
		}
	};
}
