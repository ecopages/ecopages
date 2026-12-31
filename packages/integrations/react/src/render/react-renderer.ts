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
import type { ClientRouterOptions } from '@ecopages/core/client';
import type { EcoComponent, EcoComponentConfig, EcoPageComponent, EcoPageFile } from '@ecopages/core';
import type {
	ComponentRenderInput,
	ComponentRenderResult,
	ContentWrapper,
	IntegrationRendererRenderOptions,
} from '@ecopages/core/integration';
import { buildIslandHostAttributes, getComponentIdentity } from '@ecopages/core';
import {
	createIntegrationRenderer,
	type ForeignChildInterceptionInput,
	type IntegrationRendererHookFactory,
	type IntegrationRendererHooks,
	type IntegrationRendererOptions,
	type HtmlDocumentContribution,
	type HtmlDocumentContributionContext,
	type PageBrowserGraphDeclaration,
	type PageBrowserGraphContributionContext,
	selectHydrationIslandEntries,
	type IslandClientAssets,
	type PageClientBuildEntry,
	type PageClientPlan,
} from '@ecopages/core/integration';
import type { LateFrame, RenderDelivery, StreamedRender } from '@ecopages/core/integration';
import { ECO_DOCUMENT_OWNER_ATTRIBUTE } from '@ecopages/core/integration';
import { EARLY_CLICKS_ATTRIBUTE, placeLazyTriggers } from '@ecopages/core/internal/server';
import {
	ensurePageConfigLayouts,
	moveMdxMetadataOntoPage,
	requireAppRuntime,
	resolveRenderLayouts,
} from '@ecopages/core/integration';
import type { ReactNode } from 'react';
import { hasSingleRootElement, rendersDocumentElement } from './html-boundary.ts';
import { getIslandComponentKey } from '../hydration/hydration-asset.ts';
import { REACT_PLUGIN_NAME, REACT_SSR_RENDER_TIMEOUT_MS } from '../plugin/react.constants.ts';
import type { ReactRendererConfig } from '../plugin/react.types.ts';
import { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import { MdxConfigDependencyService } from '../mdx/mdx-config-dependency.ts';
import { PageModuleService } from '../page/page-module.ts';
import { PagePayloadService } from '../hydration/page-payload.ts';
import { HydrationAssetService } from '../hydration/hydration-asset.ts';
import type { ComposedPage, DocumentShellLayoutInput } from '@ecopages/core/integration';
import type { QueuedForeignSubtreeResolutionContext, ResolveForeignSubtreeTokens } from '@ecopages/core/integration';
import { addLazyTrigger } from './first-element.ts';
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
import { assertDocumentIsRoot, assertNoSuspenseRoot } from './trigger-root-checks.ts';
import { serializePageRootId } from '../hydration/page-root-id.ts';
import { composeReactLayoutPageTree, shouldUseUnifiedReactLayoutComposition } from './unified-layout-composition.ts';
import { assertComposablePage } from './layout-compose.ts';
import { LayoutRenderTracker } from './layout-render-tracker.ts';
import {
	ISLAND_COMPONENT_REF_ATTRIBUTE,
	ISLAND_MODULE_ATTRIBUTE,
	LATE_ISLAND_MODULE_ATTRIBUTE,
	LATE_ISLAND_TRIGGER_ATTRIBUTE,
} from '../bundling/bootstrap-package-paths.ts';
import { assertIsland, assertSingleRootAroundIsland, warnIdleTrigger, warnLostProp } from './declared-island.ts';
import { renderedPage } from './rendered-page.ts';

export type { ReactRendererConfig } from '../plugin/react.types.ts';
export { BundleError, ReactRenderError } from './errors.ts';

export type ReactRendererOptions = IntegrationRendererOptions & {
	reactConfig?: ReactRendererConfig;
};

type ReactRendererRuntimeState = {
	router?: ClientRouterOptions;
	mdxExtensions: string[];
	hmrPageMetadataCache?: HmrPageMetadataCache;
	hydratePages: boolean;
	renderTimeoutMs: number;
	pageModuleService: PageModuleService;
	hydrationAssetService: HydrationAssetService;
	pagePayloadService: PagePayloadService;
	mdxConfigDependencyService: MdxConfigDependencyService;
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
	| 'wrapContent'
	| 'documentContributions'
	| 'isolatesIsland'
	| 'documentAttributes'
	| 'documentShellProps'
	| 'transformDocumentHtml'
>;

const ReactIntegrationRenderer = createIntegrationRenderer<ReactNode>(REACT_PLUGIN_NAME);

/** Renderer adapter that contributes React-specific behavior through core hooks. */
export class ReactRenderer extends ReactIntegrationRenderer {
	private reactRuntimeModules?: ReactRuntimeModules;
	private readonly runtimeStateRef: ReactRendererRuntimeStateRef;
	private readonly hookTargets: Partial<ReactRendererHookTargets>;
	/** The tracker of each composed Page, for the children its render passes to a Foreign Component. */
	private readonly renderTrackers = new WeakMap<EcoComponent, LayoutRenderTracker>();
	/** A declared Island that each island render holds in place, by the context of that render. */
	private readonly islandsInPlace = new WeakMap<object, EcoComponent>();

	private readonly serverComponents: ReactRendererConfig['serverComponents'];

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
		this.serverComponents = reactConfig?.serverComponents;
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
		this.hookTargets.isolatesIsland = (input, render) => this.isolatesIslandHook(input, render);
		this.hookTargets.wrapContent = (content, element) => this.wrapContentHook(content as ReactNode, element);
		this.hookTargets.documentShellProps = (renderOptions) => this.buildDocumentShellProps(renderOptions);
		this.hookTargets.transformDocumentHtml = (html) => this.assertDocumentHydrates(html);
		this.hookTargets.documentContributions = (context) => this.getHtmlDocumentContributionsHook(context);
		this.hookTargets.documentAttributes = (renderOptions) => this.getDocumentAttributesHook(renderOptions);
	}

	/** The options of the client router, or `undefined` when it is off. */
	get router(): ClientRouterOptions | undefined {
		return this.getRuntimeState().router;
	}

	get mdxExtensions(): string[] {
		return this.getRuntimeState().mdxExtensions;
	}

	get hmrPageMetadataCache(): HmrPageMetadataCache | undefined {
		return this.getRuntimeState().hmrPageMetadataCache;
	}

	/** Whether the browser hydrates the tree of a Page, whatever the Page's own config holds. */
	get hydratePages(): boolean {
		return this.getRuntimeState().hydratePages;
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
	private async buildPageClientBrowserAssetsHook(plan: PageClientPlan): Promise<IslandClientAssets> {
		const processedAssets = await this.hydrationAssetService.buildPageClientAssets({
			islands: this.selectIslands(plan),
			lazyEntries: plan.lazyClientEntries,
		});
		return { processedAssets };
	}

	private async collectAppBrowserClientBuildEntriesHook(plan: PageClientPlan): Promise<PageClientBuildEntry[]> {
		return this.hydrationAssetService.collectAppBrowserClientBuildEntries(this.selectIslands(plan));
	}

	/** The Islands with a root of their own: a declared one inside a tree that hydrates has none. */
	private selectIslands(plan: PageClientPlan): { file: string; config?: EcoComponentConfig }[] {
		return selectHydrationIslandEntries(plan, this.name)
			.filter(({ declared }) => !declared || !this.hydratePages)
			.map(({ file, component }) => ({ file, config: component.config }));
	}

	/**
	 * Isolates a declared Island in a tree the browser does not hydrate: that of a Page without a browser graph, a Layout
	 * around a Page of another Integration, the Html template, or a Component that got children and so is no Island
	 * itself.
	 */
	private isolatesIslandHook({ component }: ForeignChildInterceptionInput, render: ComponentRenderInput): boolean {
		const { integrationContext } = render;
		const isIslandRender = integrationContext?.componentInstanceId !== undefined;
		const hydrates = isIslandRender
			? render.children === undefined
			: render.documentPart !== 'html' && this.hydratesRenderedTree();
		if (isIslandRender && hydrates) this.islandsInPlace.set(integrationContext, component);
		if (hydrates) warnIdleTrigger(component, isIslandRender ? 'inside another island' : 'on a page that hydrates');
		return !hydrates;
	}

	private getRouterDocumentAttributes(): Record<string, string> | undefined {
		if (!this.router) {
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
		const streams = (options.Page as Partial<EcoPageComponent<unknown>>).stream === true;
		return renderedPage.run({ hydrates: this.hydratePages, streams }, () => super.render(options));
	}

	/**
	 * Renders a tree to finished HTML, within the time limit of core alone in a document that streams.
	 *
	 * @param tree - What the tree renders, named in the timeout warning.
	 * @param identifierPrefix - Starts the ids of `useId`. Left out for a finished Page alone, which the browser
	 * hydrates without one.
	 */
	private renderReactTree(
		element: ReactNode,
		tree: EcoComponent | 'queued children',
		delivery: RenderDelivery | undefined,
		identifierPrefix: string | undefined,
	): Promise<string> {
		return renderReactHtml(this.getReactRuntimeModules(), element, {
			timeoutMs: this.getRuntimeState().renderTimeoutMs,
			label: typeof tree === 'string' ? tree : (getComponentIdentity(tree)?.file ?? 'component'),
			nonce: delivery?.nonce,
			identifierPrefix,
			signal: delivery?.streams ? delivery.signal : undefined,
			clientSignal: delivery?.clientSignal,
		});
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
		runtimeContext.renderedChildrenCount = (runtimeContext.renderedChildrenCount ?? 0) + 1;
		const { delivery, renderedChildrenCount } = runtimeContext;
		const identifierPrefix = delivery && `${delivery.renderId}_c_${renderedChildrenCount}`;
		const html = await this.renderReactTree(element, 'queued children', delivery, identifierPrefix);

		return await resolveTokens(mark(restoreRuntimeChildHtml(html, runtimeContext)));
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

	/** A Component of another Integration is refused inside a server component before its markup is queued. */
	protected override createForeignChildRuntime(
		options: Parameters<InstanceType<typeof ReactIntegrationRenderer>['createForeignChildRuntime']>[0],
	): ReturnType<InstanceType<typeof ReactIntegrationRenderer>['createForeignChildRuntime']> {
		const runtime = super.createForeignChildRuntime(options);
		const { serverComponents } = this;
		if (!serverComponents) return runtime;
		return {
			interceptForeignChild: (input) => {
				serverComponents.refuseForeignComponent(input);
				return runtime.interceptForeignChild(input);
			},
		};
	}

	private wrapContentHook(content: ReactNode, wrapper: ContentWrapper): ReactNode {
		return (
			this.serverComponents?.wrapFlightContent(content, wrapper) ??
			addLazyTrigger(this.getReactRuntimeModules().react, content, wrapper)
		);
	}

	/** Fails a render whose lazy triggers would have no element, or would take the root of the document from React. */
	private assertTriggersHaveRoots(html: string, { documentPart }: ComponentRenderInput): void {
		if (documentPart === 'html') assertDocumentIsRoot(html);
		if (documentPart && renderedPage.getStore()?.streams) assertNoSuspenseRoot(html);
	}

	private getReactRuntimeContext(input: ComponentRenderInput): ReactForeignSubtreeResolutionContext | undefined {
		const runtimeContext = this.getQueuedForeignSubtreeContext<ReactForeignSubtreeResolutionContext>(input);
		if (runtimeContext) {
			runtimeContext.delivery = input.delivery;
			runtimeContext.renderTracker = this.renderTrackers.get(input.component);
		}
		return runtimeContext;
	}

	/**
	 * Whether the browser hydrates the tree `component` is part of, when it is no island.
	 *
	 * @remarks
	 * Only a React Page render says so. A partial view, or a Layout around the Page of another Integration, renders
	 * outside one and no React root hydrates it.
	 */
	private hydratesRenderedTree(): boolean {
		return renderedPage.getStore()?.hydrates ?? false;
	}

	/**
	 * Whether the Foreign Subtrees `input` renders need the element React finds them by in the browser.
	 *
	 * @remarks
	 * The Html template never hydrates. A wrapper of its own directly in `<body>` would stand where React looks for the
	 * first one of the Page, which it matches by tag alone.
	 */
	private wrapsForeignSubtrees({ documentPart }: ComponentRenderInput): boolean {
		return documentPart !== 'html' && this.hydratesRenderedTree();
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
		const wrapsForeignSubtrees = this.wrapsForeignSubtrees(input);
		const isHydratingPage = input.documentPart === 'page' && wrapsForeignSubtrees;
		const complete = (html: string) => {
			const restored = restoreChildren(html);
			return wrapsForeignSubtrees ? wrapForeignSubtreeTokens(restored, runtimeContext) : restored;
		};

		const { shell, frames } = await streamReactHtml(runtime, element, {
			renderId: delivery.renderId,
			nonce: delivery.nonce,
			signal: delivery.signal,
			onError: (error, isLogged) => delivery.onError(error, { retriesInBrowser: isHydratingPage, isLogged }),
			isDocument: input.documentPart === 'html',
		});
		this.assertLeavesDocumentToHtml(shell, input);
		this.assertTriggersHaveRoots(shell, input);
		async function* completeFrames(): AsyncGenerator<LateFrame> {
			if (isHydratingPage) yield { before: serializePageRootId(delivery.renderId), html: '', after: '' };
			for await (const frame of frames) yield { ...frame, html: complete(frame.html) };
		}
		return {
			shell: complete(shell),
			frames: completeFrames(),
			canAttachAttributes: this.rendersSingleRoot(shell, runtimeContext),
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
		const identifierPrefix =
			componentInstanceId ?? (input.documentPart === 'page' ? undefined : input.delivery?.renderId);
		const rendered = await this.renderReactTree(element, input.component, input.delivery, identifierPrefix);
		this.assertLeavesDocumentToHtml(rendered, input);
		this.assertTriggersHaveRoots(rendered, input);
		let html = restoreChildren(rendered);
		const componentFile = getComponentIdentity(componentConfig)?.file;
		const isIslandRoot =
			Boolean(componentFile && componentInstanceId && !hasResolvedChildHtml) &&
			this.rendersSingleRoot(html, runtimeContext);
		html = placeLazyTriggers(
			await this.resolveReactQueuedForeignSubtreeHtml(
				html,
				runtimeContext,
				isIslandRoot || (!componentInstanceId && this.wrapsForeignSubtrees(input)),
			),
		);
		const canAttachAttributes = hasSingleRootElement(html);

		const result = { html, canAttachAttributes, integrationName: this.name };
		return { ...result, ...(await this.wrapIslandHost(input, result, isIslandRoot)) };
	}

	/** The Island Host around the HTML of `input`, or `undefined` when the Component is no Island here. */
	private async wrapIslandHost(
		{ component, props, children, integrationContext }: ComponentRenderInput,
		{ html, canAttachAttributes }: Pick<ComponentRenderResult, 'html' | 'canAttachAttributes'>,
		isRoot: boolean,
	): Promise<Pick<ComponentRenderResult, 'html' | 'rootAttributes'> | undefined> {
		const componentConfig = component.config;
		const componentFile = getComponentIdentity(componentConfig)?.file;
		const componentInstanceId = integrationContext?.componentInstanceId;
		if (!componentInstanceId) return undefined;
		if (componentConfig?.island) {
			assertIsland(componentConfig, props, { hasChildren: children !== undefined, isRoot });
		}
		if (!canAttachAttributes || !isRoot || !componentFile) {
			assertSingleRootAroundIsland(component, integrationContext && this.islandsInPlace.get(integrationContext));
			return undefined;
		}
		if (!componentConfig?.island) warnLostProp(componentConfig, props);

		return {
			html: `<eco-island style="display:contents">${html}</eco-island>`,
			rootAttributes: await this.buildIslandRootAttributes({
				componentFile,
				componentInstanceId,
				componentConfig,
				props,
			}),
		};
	}

	/** Whether the tree has one root element, a Foreign Subtree whose token is still in `html` included. */
	private rendersSingleRoot(html: string, runtimeContext: ReactForeignSubtreeResolutionContext | undefined): boolean {
		return hasSingleRootElement(placeLazyTriggers(replaceForeignSubtreeTokens(html, runtimeContext, '<x></x>')));
	}

	/**
	 * The attributes of an Island Host: the ones every Integration stamps, and the module and component id the
	 * island bootstrap hydrates the host from.
	 *
	 * @remarks
	 * A declared `island` component throws when no browser module was built for it instead of silently staying static
	 * HTML. A non-declared island host with no module URL stays server HTML.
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
		if (!moduleUrl) {
			if (componentConfig?.island) {
				throw new ReactRenderError(
					`The React island in ${componentFile} has no built browser module. Import it from app.ts, an Endpoint, or a Page so \`ecopages build\` includes it.`,
				);
			}
			return attributes;
		}

		const componentRef = componentConfig?.identity?.id;
		return {
			...attributes,
			[EARLY_CLICKS_ATTRIBUTE]: '',
			...(typeof componentConfig?.island === 'object'
				? {
						[LATE_ISLAND_MODULE_ATTRIBUTE]: moduleUrl,
						[LATE_ISLAND_TRIGGER_ATTRIBUTE]: JSON.stringify(componentConfig.island),
					}
				: { [ISLAND_MODULE_ATTRIBUTE]: moduleUrl }),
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
			if (!this.hydratePages) {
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
	 * Fails a hydrating Page whose own React tree renders `<body>` or `<html>`, at any depth.
	 *
	 * @remarks
	 * The browser hydrates the Page into `document.body`. React takes a `<body>` or `<html>` in the tree for the element
	 * of the document, which makes that container its own ancestor: buttons work, and the first `selectionchange` of a
	 * text field, which React hears on the document, never ends its search for the root and freezes the tab. React 19.0
	 * and 19.2 both do. A `<head>` alone is left: React hydrates it from 19.1 on, and 19.0 logs a mismatch.
	 *
	 * The tree is checked before its children from another render are in it, so the markup of an Html template or
	 * another Integration does not count. A React Layout around the Page of another Integration is not hydrated, so it
	 * may render `<body>`. Late content of a streamed Page is not checked; development does not stream, so it checks
	 * the whole tree.
	 */
	private assertLeavesDocumentToHtml(html: string, input: ComponentRenderInput): void {
		if (input.documentPart !== 'page' && input.documentPart !== 'layout') return;
		if (!renderedPage.getStore()?.hydrates || !rendersDocumentElement(html)) return;
		const files = [input.component, ...(input.component.config?.layouts ?? [])].flatMap(
			(component) => getComponentIdentity(component)?.file ?? [],
		);
		const htmlTemplate = requireAppRuntime(this.appConfig).sourceKeys.toKey(
			this.appConfig.absolutePaths.htmlTemplatePath,
		);
		throw new ReactRenderError(
			[
				'A React Page that hydrates cannot render <body> or <html>, and neither can its Layouts. React hydrates the Page inside <body>, so a second one freezes the browser when a visitor types.',
				`1. In the Html template, ${htmlTemplate}, render <body>{children}</body> if it does not yet.`,
				`2. Find <body> or <html> in the Page, its Layouts or a component they render, and return a fragment in its place: <>...</>. Move its attributes to the Html template.${files.map((file) => `\n   - ${file}`).join('')}`,
				'HTML inserted with dangerouslySetInnerHTML counts too: remove the two tags from it and keep what is inside <body>.',
			].join('\n'),
		);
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
	} {
		return { pageProps: this.pagePayloadService.buildPageProps(options) };
	}

	/**
	 * Writes the page data into the document of a hydrating Page.
	 *
	 * @remarks
	 * The bootstrap cannot hydrate a Page without it, so the renderer writes it, whatever Integration owns the Html
	 * template and whether or not a router is configured.
	 */
	private getHtmlDocumentContributionsHook<C>({
		partial,
		renderOptions,
	}: HtmlDocumentContributionContext<C>): HtmlDocumentContribution[] | undefined {
		if (partial || !renderOptions || !this.hydratePages) return undefined;
		const moduleUrl = this.pagePayloadService.resolvePageModuleUrl(renderOptions.pagePackage);
		if (!moduleUrl) {
			throw new ReactRenderError(
				`${renderOptions.file} hydrates in the browser, but its Page Package has no Page module, so nothing on it would respond. The likely cause is an earlier build or asset error in the log: fix that one first.`,
			);
		}
		const { params, query, pageProps } = renderOptions;
		const layoutTiers = renderOptions.layoutEntries?.length
			? resolveRenderLayouts(renderOptions, {
					layout: renderOptions.Layout,
					layoutEntries: renderOptions.layoutEntries,
					params,
					query,
					locals: renderOptions.locals,
				}).map((layout) => layout.props ?? {})
			: undefined;
		return [
			{
				placement: 'head-append',
				html: this.pagePayloadService.buildPageDataScript({
					moduleUrl,
					pageProps,
					params,
					query,
					layoutTiers,
					routerOptions: this.router,
				}),
			},
		];
	}

	/**
	 * @remarks
	 * The bootstrap and the page data go into `<head>`, so a document without one would never hydrate.
	 */
	private assertDocumentHydrates(html: string): string {
		if (this.hydratesRenderedTree() && !/<head[\s>]/i.test(html)) {
			throw new ReactRenderError(
				'The Html template renders no <head>, so the React Page inside it cannot hydrate: Ecopages writes its scripts and data there. Render <head> in the Html template (src/includes/html.*).',
			);
		}
		return html;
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
	}: Parameters<IntegrationRendererHookFactory>[0]) => {
		const router = reactConfig?.router;
		const mdxExtensions = reactConfig?.mdxExtensions ?? ['.mdx'];
		const hmrPageMetadataCache = reactConfig?.hmrPageMetadataCache;
		const hydratePages = reactConfig?.hydratePages ?? true;
		const renderTimeoutMs = reactConfig?.renderTimeoutMs ?? REACT_SSR_RENDER_TIMEOUT_MS;
		const pageModuleService = new PageModuleService({
			mdxExtensions,
			integrationName: REACT_PLUGIN_NAME,
		});
		const hydrationAssetService = new HydrationAssetService({
			sourceKeys: requireAppRuntime(appConfig).sourceKeys,
			srcDir: appConfig.srcDir,
			hasRouter: router !== undefined,
			assetResolver,
			assetProcessingIntegration,
			hmrPageMetadataCache,
			appConfig,
		});

		runtimeStateRef.current = {
			router,
			mdxExtensions,
			hmrPageMetadataCache,
			hydratePages,
			renderTimeoutMs,
			pageModuleService,
			hydrationAssetService,
			pagePayloadService: new PagePayloadService(),
			mdxConfigDependencyService: new MdxConfigDependencyService({
				integrationName: REACT_PLUGIN_NAME,
				sourceKeys: requireAppRuntime(appConfig).sourceKeys,
				pageModuleService,
			}),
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
			isolatesIsland: (input, render) =>
				requireReactRendererHookTarget(hookTargets, 'isolatesIsland')(input, render),
			wrapContent: (content, element) =>
				requireReactRendererHookTarget(hookTargets, 'wrapContent')(content, element),
			documentShellProps: <C>(options: IntegrationRendererRenderOptions<C>) =>
				requireReactRendererHookTarget(hookTargets, 'documentShellProps')(options),
			documentContributions: <C>(context: HtmlDocumentContributionContext<C>) =>
				requireReactRendererHookTarget(hookTargets, 'documentContributions')(context),
			transformDocumentHtml: (html) => requireReactRendererHookTarget(hookTargets, 'transformDocumentHtml')(html),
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
