/**
 * React IntegrationRenderer orchestrator.
 *
 * @remarks
 * Wires services and delegates SSR / layout composition / ownership details to
 * focused modules under `render/`. Prefer changing those modules for
 * implementation work; keep this file as the IntegrationRenderer seam.
 *
 * @module
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { EcoComponent, EcoComponentConfig, EcoPageFile } from '@ecopages/core';
import type {
	ComponentRenderInput,
	ComponentRenderResult,
	IntegrationRendererRenderOptions,
} from '@ecopages/core/integration';
import { buildIslandHostAttributes, getComponentIdentity } from '@ecopages/core';
import {
	createIntegrationRenderer,
	type IntegrationRendererHookFactory,
	type IntegrationRendererHooks,
	type IntegrationRendererOptions,
	type HtmlDocumentContribution,
	type HtmlDocumentContributionContext,
	type PageBrowserGraphDeclaration,
	type PageBrowserGraphContributionContext,
	selectHydrationIslandEntries,
	type PageClientBrowserAssets,
	type PageClientBuildEntry,
	type PageClientPlan,
} from '@ecopages/core/integration';
import type { ProcessedAsset } from '@ecopages/core/integration';
import { ECO_DOCUMENT_OWNER_ATTRIBUTE } from '@ecopages/core/client';
import {
	ensurePageConfigLayouts,
	moveMdxMetadataOntoPage,
	requireAppRuntime,
	resolveRenderLayouts,
} from '@ecopages/core/integration';
import type { ReactNode } from 'react';
import { hasSingleRootElement } from './html-boundary.ts';
import { getIslandComponentKey } from '../hydration/hydration-asset.ts';
import { REACT_PLUGIN_NAME, REACT_SSR_RENDER_TIMEOUT_MS } from '../plugin/react.constants.ts';
import type { ReactRendererConfig } from '../plugin/react.types.ts';
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';
import { BundleService } from '../bundling/bundle.ts';
import { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import { MdxConfigDependencyService } from '../mdx/mdx-config-dependency.ts';
import { PageModuleService } from '../page/page-module.ts';
import { PagePayloadService } from '../hydration/page-payload.ts';
import { HydrationAssetService } from '../hydration/hydration-asset.ts';
import {
	type DocumentShellComposeChildrenContext,
	type DocumentShellComposeChildrenResult,
	type DocumentShellLayoutInput,
} from '@ecopages/core/integration';
import type { QueuedForeignSubtreeResolutionContext, ResolveForeignSubtreeTokens } from '@ecopages/core/integration';
import { asNonReactShellComponent, isReactManagedComponent } from './component-ownership.ts';
import {
	renderComponentHtml,
	renderNonReactShellComponent,
	restoreRuntimeChildHtml,
	replaceForeignSubtreeTokens,
	toReactNode,
	wrapForeignSubtreeTokens,
	type ReactComponentRenderContext,
	type ReactForeignSubtreeResolutionContext,
} from './component-ssr.ts';
import { BundleError, ReactRenderError } from './errors.ts';
import {
	renderReactHtml,
	resolveReactRuntimeModules,
	runWithRenderBudget,
	type ReactRuntimeModules,
} from './react-runtime.ts';
import { composeReactLayoutPageTree, shouldUseUnifiedReactLayoutComposition } from './unified-layout-composition.ts';
import { assertComposablePage } from './layout-compose.ts';
import { LayoutRenderTracker } from './layout-render-tracker.ts';
import { ISLAND_COMPONENT_REF_ATTRIBUTE, ISLAND_MODULE_ATTRIBUTE } from '../bundling/bootstrap-package-paths.ts';

export type { ReactRendererConfig } from '../plugin/react.types.ts';
export { BundleError, ReactRenderError } from './errors.ts';

export type ReactRendererOptions = IntegrationRendererOptions & {
	reactConfig?: ReactRendererConfig;
};

type ReactRendererRuntimeState = {
	routerAdapter?: ReactRouterAdapter;
	mdxExtensions: string[];
	hmrPageMetadataCache?: HmrPageMetadataCache;
	forceBrowserGraph: boolean;
	renderTimeoutMs: number;
	bundleService: BundleService;
	pageModuleService: PageModuleService;
	hydrationAssetService: HydrationAssetService;
	pagePayloadService: PagePayloadService;
	mdxConfigDependencyService: MdxConfigDependencyService;
	applyPendingLazyTriggers: (
		assets: ProcessedAsset[],
		configs: PageClientPlan['lazyConfigs'],
	) => PageClientBrowserAssets['lazyTriggers'];
};

type ReactRendererRuntimeStateRef = {
	current?: ReactRendererRuntimeState;
};

type ReactRendererHookTargets = Pick<
	IntegrationRendererHooks,
	| 'buildIslandClientAssets'
	| 'collectAppBrowserClientBuildEntries'
	| 'renderComponent'
	| 'renderQueuedChildren'
	| 'normalizePageModule'
	| 'collectPageBrowserGraphContribution'
	| 'composeChildren'
	| 'documentContributions'
	| 'documentAttributes'
	| 'documentShellProps'
>;

const ReactIntegrationRenderer = createIntegrationRenderer<ReactNode>(REACT_PLUGIN_NAME);

/** Whether the Page being rendered hydrates, for the Components rendered as part of its tree. */
const pageTreeHydration = new AsyncLocalStorage<boolean>();

/** Renderer adapter that contributes React-specific behavior through core hooks. */
export class ReactRenderer extends ReactIntegrationRenderer {
	private reactRuntimeModules?: ReactRuntimeModules;
	private readonly runtimeStateRef: ReactRendererRuntimeStateRef;
	private readonly hookTargets: Partial<ReactRendererHookTargets>;

	constructor(options: ReactRendererOptions) {
		const { reactConfig, ...rendererOptions } = options;
		const runtimeStateRef: ReactRendererRuntimeStateRef = {};
		const hookTargets: Partial<ReactRendererHookTargets> = {};
		const configuredHooks = createReactRendererHookFactory(reactConfig, runtimeStateRef, hookTargets);
		const additionalHooks = rendererOptions.hooks;
		const hooks: IntegrationRendererHookFactory = (factoryOptions) => {
			const reactHooks = configuredHooks(factoryOptions);
			const customHooks =
				typeof additionalHooks === 'function'
					? additionalHooks({ ...factoryOptions, hooks: reactHooks })
					: additionalHooks;
			return { ...reactHooks, ...customHooks };
		};

		super({ ...rendererOptions, hooks });

		this.runtimeStateRef = runtimeStateRef;
		this.hookTargets = hookTargets;
		this.hookTargets.buildIslandClientAssets = (plan) => this.buildPageClientBrowserAssetsHook(plan);
		this.hookTargets.collectAppBrowserClientBuildEntries = (plan) =>
			this.collectAppBrowserClientBuildEntriesHook(plan);
		this.hookTargets.renderComponent = (input) => this.renderComponentHook(input);
		this.hookTargets.renderQueuedChildren = (children, runtimeContext, resolveTokens) =>
			this.renderQueuedChildrenHook(children, runtimeContext, resolveTokens);
		this.hookTargets.normalizePageModule = (file, module) => this.normalizeImportedPageFileHook(file, module);
		this.hookTargets.collectPageBrowserGraphContribution = (context) =>
			this.collectPageBrowserGraphContributionHook(context);
		this.hookTargets.composeChildren = ({ page, layouts, foreignChildRoots }) =>
			this.resolveComposeChildren({ page, shellLayouts: layouts, foreignChildRoots });
		this.hookTargets.documentShellProps = (renderOptions) => this.buildDocumentShellProps(renderOptions);
		this.hookTargets.documentContributions = (context) => this.getHtmlDocumentContributionsHook(context);
		this.hookTargets.documentAttributes = (renderOptions) => this.getDocumentAttributesHook(renderOptions);
	}

	get routerAdapter(): ReactRouterAdapter | undefined {
		return this.getRuntimeState().routerAdapter;
	}

	get mdxExtensions(): string[] {
		return this.getRuntimeState().mdxExtensions;
	}

	get hmrPageMetadataCache(): HmrPageMetadataCache | undefined {
		return this.getRuntimeState().hmrPageMetadataCache;
	}

	get forceBrowserGraph(): boolean {
		return this.getRuntimeState().forceBrowserGraph;
	}

	get bundleService(): BundleService {
		return this.getRuntimeState().bundleService;
	}

	get pageModuleService(): PageModuleService {
		return this.getRuntimeState().pageModuleService;
	}

	get hydrationAssetService(): HydrationAssetService {
		return this.getRuntimeState().hydrationAssetService;
	}

	get pagePayloadService(): PagePayloadService {
		return this.getRuntimeState().pagePayloadService;
	}

	get mdxConfigDependencyService(): MdxConfigDependencyService {
		return this.getRuntimeState().mdxConfigDependencyService;
	}

	private getRuntimeState(): ReactRendererRuntimeState {
		if (!this.runtimeStateRef.current) {
			throw new Error('React renderer services were used before hook initialization.');
		}

		return this.runtimeStateRef.current;
	}

	/**
	 * Builds React island and lazy-entry modules in one grouped browser build.
	 */
	private async buildPageClientBrowserAssetsHook(plan: PageClientPlan): Promise<PageClientBrowserAssets> {
		const processedAssets = await this.hydrationAssetService.buildPageClientAssets({
			islands: selectHydrationIslandEntries(plan, this.name).map((entry) => ({
				file: entry.file,
				config: entry.component.config,
			})),
			lazyEntries: plan.lazyClientEntries,
		});
		return {
			processedAssets,
			lazyTriggers: this.getRuntimeState().applyPendingLazyTriggers(processedAssets, plan.lazyConfigs ?? []),
		};
	}

	private async collectAppBrowserClientBuildEntriesHook(plan: PageClientPlan): Promise<PageClientBuildEntry[]> {
		return this.hydrationAssetService.collectAppBrowserClientBuildEntries(
			selectHydrationIslandEntries(plan, this.name).map((entry) => ({
				file: entry.file,
				config: entry.component.config,
			})),
		);
	}

	private getRouterDocumentAttributes(): Record<string, string> | undefined {
		if (!this.routerAdapter) {
			return undefined;
		}

		return {
			[ECO_DOCUMENT_OWNER_ATTRIBUTE]: 'react-router',
		};
	}

	protected resolveReactRuntimeModules(): ReactRuntimeModules {
		return resolveReactRuntimeModules(requireAppRuntime(this.appConfig).serverGraph?.dir ?? this.appConfig.rootDir);
	}

	private getReactRuntimeModules(): ReactRuntimeModules {
		this.reactRuntimeModules ??= this.resolveReactRuntimeModules();
		return this.reactRuntimeModules;
	}

	/**
	 * Renders the route with the Page's hydration decision available to every Layout and document it composes.
	 *
	 * @remarks
	 * A Layout or document is rendered on its own when the Page has Foreign Children, and its config does not say
	 * whether the Page hydrates; only the Page's does.
	 */
	override render(options: IntegrationRendererRenderOptions<ReactNode>) {
		return pageTreeHydration.run(this.hydratesPageTree(), () => super.render(options));
	}

	private renderReactTree(element: ReactNode, label: string): Promise<string> {
		return renderReactHtml(this.getReactRuntimeModules(), element, {
			timeoutMs: this.getRuntimeState().renderTimeoutMs,
			label,
		});
	}

	/**
	 * Whether the browser hydrates the tree of the Page `component`.
	 *
	 * @remarks
	 * A Page hydrates with a router adapter or `explicitGraph`, whatever its own config holds.
	 */
	private hydratesPageTree(): boolean {
		return this.forceBrowserGraph || this.pageModuleService.shouldHydratePage();
	}

	/**
	 * Resolves the Foreign Subtree tokens in `html`, wrapping them in the hydration boundary only when `hydrates`.
	 */
	private resolveReactQueuedForeignSubtreeHtml(
		html: string,
		runtimeContext: ReactForeignSubtreeResolutionContext | undefined,
		hydrates: boolean,
	): Promise<string> {
		return this.resolveQueuedForeignSubtrees(
			hydrates ? wrapForeignSubtreeTokens(html, runtimeContext) : html,
			runtimeContext,
			async (children, currentRuntimeContext, resolveTokens) => ({
				html: await this.renderQueuedChildrenToHtml({
					children,
					runtimeContext: currentRuntimeContext,
					resolveTokens,
				}),
			}),
		);
	}

	private async renderQueuedChildrenToHtml(options: {
		children: unknown;
		runtimeContext: ReactForeignSubtreeResolutionContext;
		resolveTokens: ResolveForeignSubtreeTokens;
	}): Promise<string | undefined> {
		const { children, runtimeContext, resolveTokens } = options;
		if (children === undefined) {
			return undefined;
		}

		const runtime = this.getReactRuntimeModules();
		let html = await this.renderReactTree(
			runtime.react.createElement(runtime.react.Fragment, null, toReactNode(children, this.name)),
			'queued children',
		);
		html = restoreRuntimeChildHtml(html, runtimeContext);

		return await resolveTokens(html);
	}

	private buildPagePayload<C>(renderOptions: IntegrationRendererRenderOptions<C>): {
		pageModuleUrl: string | undefined;
		pageProps: Record<string, unknown>;
	} {
		const layoutTiers = renderOptions.layoutEntries?.length
			? resolveRenderLayouts(renderOptions, {
					layout: renderOptions.Layout,
					layoutEntries: renderOptions.layoutEntries,
					params: renderOptions.params,
					query: renderOptions.query,
					locals: renderOptions.locals,
				}).map((layout) => layout.props ?? {})
			: undefined;

		return {
			pageModuleUrl: this.pagePayloadService.resolvePageModuleUrl(renderOptions.pagePackage),
			pageProps: this.pagePayloadService.buildSerializedPageProps({
				pageProps: renderOptions.pageProps,
				params: renderOptions.params,
				query: renderOptions.query,
				layoutTiers,
				routerOptions: this.routerAdapter?.options,
			}),
		};
	}

	/**
	 * Renders a React component for component-level orchestration.
	 *
	 * Behavior:
	 * - SSR always returns the component's own root HTML (no synthetic wrapper).
	 * - When an explicit component instance id is provided, a stable
	 *   `data-eco-component-id` attribute is attached so island hydration can target it.
	 * - Without an explicit instance id, component renders remain plain SSR output.
	 * - When resolved child HTML is provided, that foreign subtree is treated as a pure SSR
	 *   composition step and the parent wrapper is not an island host.
	 *
	 * This preserves DOM shape for global CSS/layout selectors while keeping a
	 * deterministic mount target per component instance.
	 */
	private async renderComponentHook(input: ComponentRenderInput): Promise<ComponentRenderResult> {
		if (!isReactManagedComponent(input.component, this.name)) {
			return await this.renderForeignComponentWithSerializedHtml(input);
		}

		const runtimeContext = this.getQueuedForeignSubtreeContext<ReactForeignSubtreeResolutionContext>(input);
		return await this.renderReactManagedComponent(input, runtimeContext);
	}

	private async renderForeignComponentWithSerializedHtml(
		input: ComponentRenderInput,
	): Promise<ComponentRenderResult> {
		let props = input.props;
		if (input.children !== undefined) {
			props = {
				...input.props,
				children: typeof input.children === 'string' ? input.children : String(input.children ?? ''),
			};
		}

		const html = await renderNonReactShellComponent(
			asNonReactShellComponent<Record<string, unknown>>(input.component),
			props,
			'Component',
		);

		return {
			html,
			canAttachAttributes: true,
			integrationName: this.name,
		};
	}

	/**
	 * Emits a server island host only for eligible, single-root component renders.
	 *
	 * @remarks
	 * Renderer-owned services stay on this class so SSR helpers do not receive
	 * wrappers around the renderer's own methods.
	 */
	private async renderReactManagedComponent(
		input: ComponentRenderInput,
		runtimeContext: ReactForeignSubtreeResolutionContext | undefined,
	): Promise<ComponentRenderResult> {
		const componentConfig = input.component.config;
		const context: ReactComponentRenderContext = {
			componentInstanceId: input.integrationContext?.componentInstanceId,
		};
		const hasResolvedChildHtml = input.children !== undefined;
		let html = await renderComponentHtml({
			input,
			context,
			runtimeContext,
			runtime: this.getReactRuntimeModules(),
			timeoutMs: this.getRuntimeState().renderTimeoutMs,
			label: getComponentIdentity(input.component)?.file ?? 'component',
		});
		const componentFile = getComponentIdentity(componentConfig)?.file;
		const isIslandRoot =
			Boolean(componentFile && context.componentInstanceId && !hasResolvedChildHtml) &&
			hasSingleRootElement(replaceForeignSubtreeTokens(html, runtimeContext, '<x></x>'));
		html = await this.resolveReactQueuedForeignSubtreeHtml(
			html,
			runtimeContext,
			isIslandRoot || (!context.componentInstanceId && (pageTreeHydration.getStore() ?? this.hydratesPageTree())),
		);
		const canAttachAttributes = hasSingleRootElement(html);

		let rootAttributes: Record<string, string> | undefined;
		if (canAttachAttributes && isIslandRoot && componentFile && context.componentInstanceId) {
			rootAttributes = await this.buildIslandRootAttributes({
				componentFile,
				componentInstanceId: context.componentInstanceId,
				componentConfig,
				props: input.props,
			});
			html = `<eco-island style="display:contents">${html}</eco-island>`;
		}

		return {
			html,
			canAttachAttributes,
			integrationName: this.name,
			rootAttributes,
		};
	}

	/**
	 * The attributes of an Island Host: the ones every Integration stamps, and the module and component id the
	 * island bootstrap hydrates the host from.
	 *
	 * @remarks
	 * A host with no module URL, which a build that recorded none leaves, is not hydrated and stays server HTML.
	 */
	private async buildIslandRootAttributes(options: {
		componentFile: string;
		componentInstanceId: string;
		componentConfig: EcoComponentConfig | undefined;
		props: Record<string, unknown>;
	}): Promise<Record<string, string>> {
		const { componentFile, componentInstanceId, componentConfig, props } = options;
		const attributes = buildIslandHostAttributes({
			integrationName: this.name,
			componentInstanceId,
			componentKey: getIslandComponentKey(
				requireAppRuntime(this.appConfig).sourceKeys.toKey(componentFile),
				componentConfig,
			),
			props,
		});
		const moduleUrl = await this.hydrationAssetService.resolveIslandModuleUrl(componentFile);
		if (!moduleUrl) return attributes;

		const componentRef = componentConfig?.identity?.id;
		return {
			...attributes,
			[ISLAND_MODULE_ATTRIBUTE]: moduleUrl,
			...(componentRef && { [ISLAND_COMPONENT_REF_ATTRIBUTE]: componentRef }),
		};
	}

	private async renderQueuedChildrenHook(
		children: unknown,
		runtimeContext: QueuedForeignSubtreeResolutionContext,
		resolveTokens: ResolveForeignSubtreeTokens,
	): Promise<{ html?: string }> {
		if (children === undefined) {
			return {};
		}

		const html = await this.renderQueuedChildrenToHtml({
			children,
			runtimeContext: runtimeContext as ReactForeignSubtreeResolutionContext,
			resolveTokens,
		});
		return html === undefined ? {} : { html };
	}

	/**
	 * Checks if the given file path corresponds to an MDX file based on configured extensions.
	 * @param filePath - The file path to check
	 * @returns True if the file is an MDX file
	 */
	public isMdxFile(filePath: string): boolean {
		return this.pageModuleService.isMdxFile(filePath);
	}

	private normalizeImportedPageFileHook<TPageModule extends EcoPageFile>(
		file: string,
		pageModule: TPageModule,
	): TPageModule {
		const reactModule = pageModule as TPageModule & { config?: EcoComponentConfig };
		const { default: Page, config } = reactModule;

		if (!this.pageModuleService.isMdxFile(file)) {
			return pageModule;
		}

		if (config) {
			ensurePageConfigLayouts(config);
			Page.config = config;
		}

		return { ...moveMdxMetadataOntoPage(reactModule), default: Page, config } as unknown as TPageModule;
	}

	private async collectPageBrowserGraphContributionHook(
		context: PageBrowserGraphContributionContext,
	): Promise<PageBrowserGraphDeclaration> {
		try {
			const { file: pagePath, pageModule } = context;
			const shouldHydrate = this.forceBrowserGraph || this.pageModuleService.shouldHydratePage();
			if (!shouldHydrate) {
				return {};
			}

			const isMdx = this.pageModuleService.isMdxFile(pagePath);

			const dependencies = await this.hydrationAssetService.createPageBrowserGraphDependencies(
				getComponentIdentity(pageModule.default)?.file ?? pagePath,
			);
			if (!isMdx) return { dependencies };
			return {
				dependencies,
				...this.mdxConfigDependencyService.collectMdxConfigContribution(
					pagePath,
					(pageModule as EcoPageFile & { config?: EcoComponentConfig }).config,
				),
			};
		} catch (error) {
			if (error instanceof BundleError) {
				console.error('[ecopages] Bundle errors:', error.logs);
			}

			throw new ReactRenderError(
				`Failed to generate hydration script: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	private async composeReactLayoutPageChildrenForShell(
		page: { component: EcoComponent; props: Record<string, unknown> },
		context: DocumentShellComposeChildrenContext,
	): Promise<DocumentShellComposeChildrenResult> {
		const pageComponent = assertComposablePage(page.component);
		const shellEntries = context.layouts.map((layout) => ({
			component: layout.component,
			props: layout.props,
		}));
		const runtime = this.getReactRuntimeModules();
		const renderTracker = new LayoutRenderTracker();
		const tree = composeReactLayoutPageTree(pageComponent, page.props, shellEntries, {
			react: runtime.react,
			renderTracker,
			tierProps: shellEntries.map((entry) => entry.props ?? {}),
		});
		const runtimeInput: ComponentRenderInput = {
			component: page.component,
			props: page.props,
			integrationContext: {
				rendererCache: context.rendererCache as ReactForeignSubtreeResolutionContext['rendererCache'],
			},
		};
		const runtimeContext = this.getQueuedForeignSubtreeContext<ReactForeignSubtreeResolutionContext>(runtimeInput);
		const html = await this.renderReactTree(tree, getComponentIdentity(page.component)?.file ?? 'page');
		const layoutWithoutChildren = renderTracker.findLayoutWithoutChildren(page.component);
		if (layoutWithoutChildren) this.onLayoutChildrenNotRendered(layoutWithoutChildren);
		return {
			children: await this.resolveReactQueuedForeignSubtreeHtml(html, runtimeContext, this.hydratesPageTree()),
		};
	}

	protected resolveComposeChildren(options: {
		page: { component: EcoComponent; props: Record<string, unknown> };
		shellLayouts: DocumentShellLayoutInput[];
		foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	}): ((context: DocumentShellComposeChildrenContext) => Promise<DocumentShellComposeChildrenResult>) | undefined {
		const { page, shellLayouts, foreignChildRoots } = options;
		if (
			!shouldUseUnifiedReactLayoutComposition({
				page: page.component,
				shellLayouts,
				reactIntegrationName: this.name,
			})
		) {
			return undefined;
		}

		if (
			this.hasForeignChildDescendants(page.component, foreignChildRoots) ||
			shellLayouts.some((layout) => this.hasForeignChildDescendants(layout.component))
		) {
			return undefined;
		}

		return (context) => this.composeReactLayoutPageChildrenForShell(page, context);
	}

	private buildDocumentShellProps<C>(options: IntegrationRendererRenderOptions<C>): {
		pageProps: Record<string, unknown>;
		documentProps?: Record<string, unknown>;
	} {
		const pagePayload = this.buildPagePayload(options);

		return {
			pageProps: pagePayload.pageProps,
			documentProps: pagePayload.pageModuleUrl ? { pageModuleUrl: pagePayload.pageModuleUrl } : undefined,
		};
	}

	private getHtmlDocumentContributionsHook<C>(
		options: HtmlDocumentContributionContext<C>,
	): HtmlDocumentContribution[] | undefined {
		const renderOptions = options.renderOptions;
		if (options.partial || !renderOptions) return undefined;
		if (!this.routerAdapter) return this.buildRouterlessPageDataContributions(renderOptions);
		if (isReactManagedComponent(renderOptions.HtmlTemplate, this.name)) return undefined;

		const pagePayload = this.buildPagePayload(renderOptions);

		return this.pagePayloadService.buildNonReactDocumentContributions({
			htmlTemplate: renderOptions.HtmlTemplate,
			pageProps: pagePayload.pageProps,
			pageModuleUrl: pagePayload.pageModuleUrl,
			reactIntegrationName: this.name,
			routerEnabled: true,
		});
	}

	/**
	 * Publishes the props of a hydrating Page that has no router.
	 *
	 * @remarks
	 * A router's Html shell emits `__ECO_PAGE_DATA__` itself (`EcoPropsScript`). Without a router nothing does, so the
	 * hydration entry and a direct HMR update would read empty props. The script is a head contribution, whatever
	 * Integration owns the Html template, and only a Page the browser hydrates gets it.
	 */
	private buildRouterlessPageDataContributions<C>(
		renderOptions: IntegrationRendererRenderOptions<C>,
	): HtmlDocumentContribution[] | undefined {
		if (!this.hydratesPageTree()) return undefined;
		const pagePayload = this.buildPagePayload(renderOptions);
		return [
			{
				placement: 'head-append',
				html: this.pagePayloadService.buildPageDataScript(pagePayload.pageProps, pagePayload.pageModuleUrl),
			},
		];
	}

	private getDocumentAttributesHook<C>(
		_renderOptions: IntegrationRendererRenderOptions<C>,
	): Record<string, string> | undefined {
		return this.getRouterDocumentAttributes();
	}
}

function createReactRendererHookFactory(
	reactConfig: ReactRendererConfig | undefined,
	runtimeStateRef: ReactRendererRuntimeStateRef,
	hookTargets: Partial<ReactRendererHookTargets>,
): IntegrationRendererHookFactory {
	return ({
		appConfig,
		assetProcessingIntegration,
		assetProcessingService,
		applyPendingLazyTriggers,
	}: Parameters<IntegrationRendererHookFactory>[0]) => {
		const routerAdapter = reactConfig?.routerAdapter;
		const mdxExtensions = reactConfig?.mdxExtensions ?? ['.mdx'];
		const hmrPageMetadataCache = reactConfig?.hmrPageMetadataCache;
		const forceBrowserGraph = reactConfig?.forceBrowserGraph ?? false;
		const renderTimeoutMs = reactConfig?.renderTimeoutMs ?? REACT_SSR_RENDER_TIMEOUT_MS;
		const bundleService = new BundleService({
			rootDir: appConfig.rootDir,
			appConfig,
			hostIntegrationName: REACT_PLUGIN_NAME,
			getMdxLoaderPlugin: reactConfig?.getMdxLoaderPlugin,
		});
		const pageModuleService = new PageModuleService({
			mdxExtensions,
			integrationName: REACT_PLUGIN_NAME,
			hasRouterAdapter: Boolean(routerAdapter),
		});
		const hydrationAssetService = new HydrationAssetService({
			sourceKeys: requireAppRuntime(appConfig).sourceKeys,
			srcDir: appConfig.srcDir,
			routerAdapter,
			assetProcessingService,
			assetProcessingIntegration,
			bundleService,
			hmrPageMetadataCache,
			appConfig,
		});

		runtimeStateRef.current = {
			routerAdapter,
			mdxExtensions,
			hmrPageMetadataCache,
			forceBrowserGraph,
			renderTimeoutMs,
			bundleService,
			pageModuleService,
			hydrationAssetService,
			pagePayloadService: new PagePayloadService(),
			mdxConfigDependencyService: new MdxConfigDependencyService({
				integrationName: REACT_PLUGIN_NAME,
				sourceKeys: requireAppRuntime(appConfig).sourceKeys,
				pageModuleService,
			}),
			applyPendingLazyTriggers,
		};

		return {
			buildIslandClientAssets: (plan) =>
				requireReactRendererHookTarget(hookTargets, 'buildIslandClientAssets')(plan),
			collectAppBrowserClientBuildEntries: (plan) =>
				requireReactRendererHookTarget(hookTargets, 'collectAppBrowserClientBuildEntries')(plan),
			renderComponent: (input) => requireReactRendererHookTarget(hookTargets, 'renderComponent')(input),
			renderQueuedChildren: (children, runtimeContext, resolveTokens) =>
				requireReactRendererHookTarget(hookTargets, 'renderQueuedChildren')(
					children,
					runtimeContext,
					resolveTokens,
				),
			normalizePageModule: (file, module) =>
				requireReactRendererHookTarget(hookTargets, 'normalizePageModule')(file, module),
			collectPageBrowserGraphContribution: (context) =>
				requireReactRendererHookTarget(hookTargets, 'collectPageBrowserGraphContribution')(context),
			composeChildren: (input) => requireReactRendererHookTarget(hookTargets, 'composeChildren')(input),
			documentShellProps: <C>(options: IntegrationRendererRenderOptions<C>) =>
				requireReactRendererHookTarget(hookTargets, 'documentShellProps')(options),
			documentContributions: <C>(context: HtmlDocumentContributionContext<C>) =>
				requireReactRendererHookTarget(hookTargets, 'documentContributions')(context),
			documentAttributes: <C>(options: IntegrationRendererRenderOptions<C>) =>
				requireReactRendererHookTarget(hookTargets, 'documentAttributes')(options),
			renderRoute: (options, render) =>
				runWithRenderBudget({ timeoutMs: renderTimeoutMs, label: options.file }, render),
		} satisfies IntegrationRendererHooks;
	};
}

function requireReactRendererHookTarget<K extends keyof ReactRendererHookTargets>(
	hookTargets: Partial<ReactRendererHookTargets>,
	name: K,
): NonNullable<ReactRendererHookTargets[K]> {
	const hookTarget = hookTargets[name];
	if (!hookTarget) {
		throw new Error(`React renderer hook "${name}" was called before the renderer was initialized.`);
	}

	return hookTarget;
}
