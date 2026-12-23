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
import type { EcoComponent, EcoComponentConfig, EcoPageComponent, EcoPageFile } from '@ecopages/core';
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
import type { LateFrame, RenderDelivery, StreamedRender } from '@ecopages/core/integration';
import type { ProcessedAsset } from '@ecopages/core/integration';
import { ECO_DOCUMENT_OWNER_ATTRIBUTE } from '@ecopages/core/integration';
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
import { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import { MdxConfigDependencyService } from '../mdx/mdx-config-dependency.ts';
import { PageModuleService } from '../page/page-module.ts';
import { PagePayloadService } from '../hydration/page-payload.ts';
import { HydrationAssetService } from '../hydration/hydration-asset.ts';
import type { ComposedPage, DocumentShellLayoutInput } from '@ecopages/core/integration';
import type { QueuedForeignSubtreeResolutionContext, ResolveForeignSubtreeTokens } from '@ecopages/core/integration';
import { asNonReactShellComponent, isReactManagedComponent } from './component-ownership.ts';
import {
	createComponentTree,
	renderNonReactShellComponent,
	restoreRuntimeChildHtml,
	replaceForeignSubtreeTokens,
	toReactNode,
	wrapForeignSubtreeTokens,
	type ReactForeignSubtreeResolutionContext,
} from './component-ssr.ts';
import { BundleError, ReactRenderError } from './errors.ts';
import {
	renderReactHtml,
	resolveReactRuntimeModules,
	runWithRenderBudget,
	type ReactRuntimeModules,
} from './react-runtime.ts';
import { streamReactHtml } from './react-stream.ts';
import { serializePageRootId } from '../hydration/page-root-id.ts';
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
	| 'streamComponent'
	| 'renderQueuedChildren'
	| 'normalizePageModule'
	| 'collectPageBrowserGraphContribution'
	| 'composePage'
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
	/** The tracker of each composed Page, for the children its render passes to a Foreign Component. */
	private readonly renderTrackers = new WeakMap<EcoComponent, LayoutRenderTracker>();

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
		this.hookTargets.streamComponent = (input, delivery) => this.streamComponentHook(input, delivery);
		this.hookTargets.renderQueuedChildren = (children, runtimeContext, resolveTokens) =>
			this.renderQueuedChildrenHook(children, runtimeContext, resolveTokens);
		this.hookTargets.normalizePageModule = (file, module) => this.normalizeImportedPageFileHook(file, module);
		this.hookTargets.collectPageBrowserGraphContribution = (context) =>
			this.collectPageBrowserGraphContributionHook(context);
		this.hookTargets.composePage = ({ page, layouts }) => this.composePageHook(page, layouts);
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
	 * The Html template, and a Layout around or inside a Layout of another Integration, render on their own, and their
	 * config does not say whether the Page hydrates; only the Page's does.
	 */
	override render(options: IntegrationRendererRenderOptions<ReactNode>) {
		return pageTreeHydration.run(this.hydratesPageTree(), () => super.render(options));
	}

	/**
	 * Renders a tree to finished HTML, within the time limit of core alone in a document that streams.
	 *
	 * @param tree - What the tree renders, named in the timeout warning.
	 */
	private renderReactTree(
		element: ReactNode,
		tree: EcoComponent | 'queued children',
		delivery: RenderDelivery | undefined,
	): Promise<string> {
		return renderReactHtml(this.getReactRuntimeModules(), element, {
			timeoutMs: this.getRuntimeState().renderTimeoutMs,
			label: typeof tree === 'string' ? tree : (getComponentIdentity(tree)?.file ?? 'component'),
			nonce: delivery?.nonce,
			signal: delivery?.streams ? delivery.signal : undefined,
			clientSignal: delivery?.clientSignal,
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

		const { react } = this.getReactRuntimeModules();
		const content = toReactNode(children, this.name);
		const { element, mark } = runtimeContext.renderTracker?.trackForeignChildren(content) ?? {
			element: react.createElement(react.Fragment, null, content),
			mark: (html: string) => html,
		};
		const html = await this.renderReactTree(element, 'queued children', runtimeContext.delivery);

		return await resolveTokens(mark(restoreRuntimeChildHtml(html, runtimeContext)));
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

		const runtimeContext = this.getReactRuntimeContext(input);
		return await this.renderReactManagedComponent(input, runtimeContext);
	}

	private getReactRuntimeContext(input: ComponentRenderInput): ReactForeignSubtreeResolutionContext | undefined {
		const runtimeContext = this.getQueuedForeignSubtreeContext<ReactForeignSubtreeResolutionContext>(input);
		if (runtimeContext) {
			runtimeContext.delivery = input.delivery;
			runtimeContext.renderTracker = this.renderTrackers.get(input.component);
		}
		return runtimeContext;
	}

	/** Whether the browser hydrates the tree `component` is part of, when it is no island. */
	private hydratesRenderedTree(): boolean {
		return pageTreeHydration.getStore() ?? this.hydratesPageTree();
	}

	/**
	 * Streams the Page, composed with its Layouts when they are React components, a separate Layout or the Html
	 * template.
	 *
	 * @remarks
	 * Only a Page hydrates, so only its failed boundaries are retried in the browser, and only its id prefix is sent.
	 * React's render waits on the time limit of core, so `renderTimeoutMs` does not apply.
	 */
	private async streamComponentHook(
		input: ComponentRenderInput,
		delivery: RenderDelivery,
	): Promise<StreamedRender & Omit<ComponentRenderResult, 'html'>> {
		if (!isReactManagedComponent(input.component, this.name)) {
			const { html, ...result } = await this.renderForeignComponentWithSerializedHtml(input);
			return { ...result, shell: html, frames: (async function* () {})() };
		}

		const runtimeContext = this.getReactRuntimeContext(input);
		const runtime = this.getReactRuntimeModules();
		const { element, restoreChildren } = createComponentTree({ input, runtimeContext, react: runtime.react });
		const wrapsForeignSubtrees = this.hydratesRenderedTree();
		const isHydratingPage = input.documentPart === 'page' && wrapsForeignSubtrees;
		const complete = (html: string) => {
			const restored = restoreChildren(html);
			return wrapsForeignSubtrees ? wrapForeignSubtreeTokens(restored, runtimeContext) : restored;
		};

		const { shell, frames } = await streamReactHtml(runtime, element, {
			renderId: delivery.renderId,
			nonce: delivery.nonce,
			signal: delivery.signal,
			onError: (error) => delivery.onError(error, { retriesInBrowser: isHydratingPage }),
			isDocument: input.documentPart === 'html',
		});
		async function* completeFrames(): AsyncGenerator<LateFrame> {
			if (isHydratingPage) yield { before: serializePageRootId(delivery.renderId), html: '', after: '' };
			for await (const frame of frames) yield { ...frame, html: complete(frame.html) };
		}
		return {
			shell: complete(shell),
			frames: completeFrames(),
			canAttachAttributes: hasSingleRootElement(replaceForeignSubtreeTokens(shell, runtimeContext, '<x></x>')),
			integrationName: this.name,
		};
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
		const componentInstanceId = input.integrationContext?.componentInstanceId;
		const hasResolvedChildHtml = input.children !== undefined;
		const { react } = this.getReactRuntimeModules();
		const { element, restoreChildren } = createComponentTree({ input, runtimeContext, react });
		let html = restoreChildren(await this.renderReactTree(element, input.component, input.delivery));
		const componentFile = getComponentIdentity(componentConfig)?.file;
		const isIslandRoot =
			Boolean(componentFile && componentInstanceId && !hasResolvedChildHtml) &&
			hasSingleRootElement(replaceForeignSubtreeTokens(html, runtimeContext, '<x></x>'));
		html = await this.resolveReactQueuedForeignSubtreeHtml(
			html,
			runtimeContext,
			isIslandRoot || (!componentInstanceId && this.hydratesRenderedTree()),
		);
		const canAttachAttributes = hasSingleRootElement(html);

		let rootAttributes: Record<string, string> | undefined;
		if (canAttachAttributes && isIslandRoot && componentFile && componentInstanceId) {
			rootAttributes = await this.buildIslandRootAttributes({
				componentFile,
				componentInstanceId,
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

	/**
	 * @remarks
	 * React reveals late content before the browser hydrates the Page, and hydration then has to find the tree the
	 * server rendered. Around a Layout of another Integration it finds that Layout's markup instead.
	 *
	 * @throws When a hydrating Page streams inside a Layout of another Integration, on every request, so that
	 * development, which does not stream, fails too.
	 */
	private assertStreamedPageHydrates(page: EcoComponent, shellLayouts: DocumentShellLayoutInput[]): void {
		if ((page as Partial<EcoPageComponent<unknown>>).stream !== true) return;
		if (!isReactManagedComponent(page, this.name) || !this.hydratesRenderedTree()) return;
		const foreign = shellLayouts.find((layout) => !isReactManagedComponent(layout.component, this.name));
		if (!foreign) return;
		const layoutFile = getComponentIdentity(foreign.component)?.file ?? 'a Layout with no file';
		const pageFile = getComponentIdentity(page)?.file ?? 'A React Page';
		throw new ReactRenderError(
			`${pageFile} sets "stream: true" and hydrates in the browser, so its Layouts must be React components, but ${layoutFile} is not. Remove "stream: true" from the Page, or use React Layouts.`,
		);
	}

	/** Composes a Page whose Layouts are all React components, so a Layout's context reaches the Page. */
	private composePageHook(
		page: { component: EcoComponent; props: Record<string, unknown> },
		shellLayouts: DocumentShellLayoutInput[],
	): ComposedPage | undefined {
		this.assertStreamedPageHydrates(page.component, shellLayouts);
		if (
			!shouldUseUnifiedReactLayoutComposition({
				page: page.component,
				shellLayouts,
				reactIntegrationName: this.name,
			})
		) {
			return undefined;
		}

		const pageComponent = assertComposablePage(page.component);
		const { react } = this.getReactRuntimeModules();
		const renderTracker = new LayoutRenderTracker(react, page.component);
		const component: EcoComponent = Object.assign(
			(props: Record<string, unknown>) =>
				composeReactLayoutPageTree(pageComponent, props, shellLayouts, {
					react,
					renderTracker,
					tierProps: shellLayouts.map((layout) => layout.props ?? {}),
				}),
			{ config: page.component.config },
		);
		this.renderTrackers.set(component, renderTracker);
		return {
			component,
			props: page.props,
			readMarkup: (html) => renderTracker.readMarkup(html),
			findLayoutWithoutChildren: () => renderTracker.findLayoutWithoutChildren(),
		};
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
		assetResolver,
		applyPendingLazyTriggers,
	}: Parameters<IntegrationRendererHookFactory>[0]) => {
		const routerAdapter = reactConfig?.routerAdapter;
		const mdxExtensions = reactConfig?.mdxExtensions ?? ['.mdx'];
		const hmrPageMetadataCache = reactConfig?.hmrPageMetadataCache;
		const forceBrowserGraph = reactConfig?.forceBrowserGraph ?? false;
		const renderTimeoutMs = reactConfig?.renderTimeoutMs ?? REACT_SSR_RENDER_TIMEOUT_MS;
		const pageModuleService = new PageModuleService({
			mdxExtensions,
			integrationName: REACT_PLUGIN_NAME,
			hasRouterAdapter: Boolean(routerAdapter),
		});
		const hydrationAssetService = new HydrationAssetService({
			sourceKeys: requireAppRuntime(appConfig).sourceKeys,
			srcDir: appConfig.srcDir,
			routerAdapter,
			assetResolver,
			assetProcessingIntegration,
			hmrPageMetadataCache,
			appConfig,
		});

		runtimeStateRef.current = {
			routerAdapter,
			mdxExtensions,
			hmrPageMetadataCache,
			forceBrowserGraph,
			renderTimeoutMs,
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
			streamComponent: (input, delivery) =>
				requireReactRendererHookTarget(hookTargets, 'streamComponent')(input, delivery),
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
			composePage: (input) => requireReactRendererHookTarget(hookTargets, 'composePage')(input),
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
