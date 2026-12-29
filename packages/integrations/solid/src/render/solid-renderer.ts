import {
	buildIslandHostAttributes,
	type EcoComponent,
	type EcoComponentConfig,
	type EcoPageFile,
	getComponentOwner,
} from '@ecopages/core';
import {
	type ComponentRenderInput,
	type ForeignChildInterceptionInput,
	createIntegrationRenderer,
	ensurePageConfigLayouts,
	type IntegrationRendererHookFactory,
	type IntegrationRendererOptions,
	LayoutChildrenNotRenderedError,
	moveMdxMetadataOntoPage,
	type PageClientPlan,
	type PageClientPlanIslandEntry,
	selectHydrationIslandEntries,
} from '@ecopages/core/integration';
import { type ClientRouterOptions, ECO_DOCUMENT_OWNER_ATTRIBUTE } from '@ecopages/core/client';
import { isHydratable } from 'solid-js';
import { composeView, renderOutlet, type ViewPart } from '../compose-view.ts';
import { createModuleEntryAsset, createRootAssets, type RootBootstraps, type RootSource } from '../root/root-assets.ts';
import { rejectHeadTags } from '../solid-internals/head-tags.ts';
import { foreignSubtree, openForeignSubtree, wrapContent } from '../solid-internals/server-markup.ts';
import {
	BOOTSTRAP_PACKAGE,
	BOOTSTRAP_SCRIPT_ID,
	DEVELOPMENT_BOOTSTRAP_PACKAGE,
	DEVELOPMENT_LATE_BOOTSTRAP_PACKAGE,
	LATE_BOOTSTRAP_PACKAGE,
	LATE_BOOTSTRAP_SCRIPT_ID,
	ROUTER_BOOTSTRAP_PACKAGE,
	ROUTER_OWNER,
	ROUTER_SCRIPT_ID,
	SOLID_PLUGIN_NAME,
} from '../solid.constants.ts';
import { assertDocumentHead, assertLeavesDocumentToHtml, dropDocumentElements } from './document-elements.ts';
import { markHydrationData, renderFinished } from './finished-render.ts';
import { warnIslandInPlace } from './island-in-place.ts';
import { type ComposedPageRoot, prepareView } from './solid-root.ts';
import { streamView } from './streamed-render.ts';

const BOOTSTRAPS: RootBootstraps = {
	direct: {
		importPath: BOOTSTRAP_PACKAGE,
		developmentImportPath: DEVELOPMENT_BOOTSTRAP_PACKAGE,
		scriptId: BOOTSTRAP_SCRIPT_ID,
	},
	late: {
		importPath: LATE_BOOTSTRAP_PACKAGE,
		developmentImportPath: DEVELOPMENT_LATE_BOOTSTRAP_PACKAGE,
		scriptId: LATE_BOOTSTRAP_SCRIPT_ID,
	},
	router: {
		importPath: ROUTER_BOOTSTRAP_PACKAGE,
		developmentImportPath: ROUTER_BOOTSTRAP_PACKAGE,
		scriptId: ROUTER_SCRIPT_ID,
	},
};
const RESULT = { canAttachAttributes: true, integrationName: SOLID_PLUGIN_NAME };

/** Whether Solid owns a Page or a Layout of it. One without an owner, such as a plain function, is part of its Page. */
const isSolid = (component: EcoComponent): boolean =>
	getComponentOwner(component, SOLID_PLUGIN_NAME) === SOLID_PLUGIN_NAME;

/** Tells which Layouts read their children, since the one that does not leaves the Page out. */
function trackChildren(layouts: readonly ViewPart[]) {
	const read = new Set<ViewPart>();
	const tracked = layouts.map((layout) => ({ ...layout, onChildren: () => read.add(layout) }));
	return { tracked, findUnread: () => layouts.find((layout) => !read.has(layout)) };
}

/** The files a hydrated Page came from: its own and those of its Layouts. */
function getPageFiles({ config }: EcoComponent): string[] {
	const { identity, layouts = [] } = config ?? {};
	return [identity?.file, ...layouts.map((layout) => layout.config?.identity?.file)].filter(
		(file) => file !== undefined,
	);
}

/** The files of the islands of a plan. A declared one can be in children that are HTML in the browser, also on a Page that hydrates. */
const toRootSource = ({ file, component }: PageClientPlanIslandEntry): RootSource => ({
	file,
	isLate: typeof component.config?.island === 'object',
});

/** @throws When an Island of a Solid tree got children, which would not be in the browser. */
function assertNoChildren({ component, props }: ForeignChildInterceptionInput): void {
	if (props.children === undefined) return;
	throw new Error(
		`[ecopages] The island in ${component.config?.identity?.file ?? 'an unknown file'} got children, and an island in a Solid tree takes none: they would not be in the browser. Render them inside the island, or make only the interactive part of it the island.`,
	);
}

/**
 * Whether a Solid Component is part of the tree around it, rather than an Island of its own.
 *
 * @remarks
 * It is asked before anything reads the props: reading JSX in a prop creates it, and Solid counts what it creates to
 * number the elements for hydration.
 *
 * @throws When an Island got children.
 */
function rendersInPlace(input: ForeignChildInterceptionInput, around: ComponentRenderInput): boolean {
	const { component } = input;
	if (!component.config?.island || component === around.component) return true;
	if (isHydratable()) {
		warnIslandInPlace(component, around);
		return true;
	}
	assertNoChildren(input);
	return false;
}

/** With `hydratePages: false` a Page is HTML, and only its Islands hydrate. A client router runs Pages with `router`. */
export type SolidRendererSettings = {
	hydratePages: boolean;
	mdxExtensions?: readonly string[];
	router?: ClientRouterOptions;
};

function isMdxFile(file: string, mdxExtensions: readonly string[]): boolean {
	return mdxExtensions.some((extension) => file.endsWith(extension));
}

function normalizeMdxPageModule<TPageModule extends EcoPageFile>(pageModule: TPageModule): TPageModule {
	const mdxModule = pageModule as TPageModule & { config?: EcoComponentConfig };
	const { default: Page, config } = mdxModule;
	if (typeof Page !== 'function') {
		throw new TypeError('MDX file must export a callable default component.');
	}
	const attributedConfig = config ?? Page.config;
	if (attributedConfig) {
		ensurePageConfigLayouts(attributedConfig);
		Page.config = attributedConfig;
	}
	return { ...moveMdxMetadataOntoPage(mdxModule), default: Page, config: attributedConfig } as unknown as TPageModule;
}

let rendersOutsideRoutes = 0;

const createHooks = (
	{ hydratePages, mdxExtensions = [], router }: SolidRendererSettings,
	{ appConfig, assetResolver, assetProcessingIntegration }: Parameters<IntegrationRendererHookFactory>[0],
): ReturnType<IntegrationRendererHookFactory> => {
	const composedPages = new WeakMap<EcoComponent, ComposedPageRoot>();
	const persistsLayouts = router !== undefined && router.persistLayouts !== false;

	const prepare = async (input: ComponentRenderInput) => {
		const renderId = `${input.delivery?.renderId ?? `eco-solid-${++rendersOutsideRoutes}`}-`;
		const prepared = await prepareView(appConfig, input, renderId, {
			composed: composedPages.get(input.component),
			hydratePages,
			router,
		});
		const ownsHead = input.documentPart === 'html';
		return { ...prepared, renderId, view: ownsHead ? prepared.view : rejectHeadTags(prepared.view) };
	};

	const createIslandAssets = (plan: PageClientPlan) =>
		createRootAssets(
			appConfig,
			selectHydrationIslandEntries(plan, SOLID_PLUGIN_NAME).map(toRootSource),
			BOOTSTRAPS,
		);

	return {
		normalizePageModule: <TPageModule extends EcoPageFile>(file: string, pageModule: TPageModule): TPageModule =>
			isMdxFile(file, mdxExtensions) ? normalizeMdxPageModule(pageModule) : pageModule,
		renderComponent: async (input) => {
			const { view, renderId, hydrates, lazy, open, close, isIsland } = await prepare(input);
			const componentInstanceId = input.integrationContext?.componentInstanceId;
			const html = await renderFinished({ view, renderId, hydrates, lazy, delivery: input.delivery });
			if (input.documentPart === 'page') assertLeavesDocumentToHtml(html, getPageFiles(input.component));
			return {
				...RESULT,
				html: `${open}${isIsland ? markHydrationData(html, renderId) : html}${close}${lazy?.links() ?? ''}`,
				...(isIsland &&
					componentInstanceId && {
						rootAttributes: buildIslandHostAttributes({
							integrationName: SOLID_PLUGIN_NAME,
							componentInstanceId,
						}),
					}),
			};
		},
		streamComponent: async (input, delivery) => {
			const { view, renderId, hydrates, lazy, open, close } = await prepare({ ...input, delivery });
			const isDocument = input.documentPart === 'html';
			const { shell, frames } = await streamView({ view, renderId, hydrates, lazy, delivery, isDocument });
			const result = { ...RESULT, shell: `${open}${shell}${close}${lazy?.links() ?? ''}`, frames };
			if (input.documentPart !== 'page') return result;
			const files = getPageFiles(input.component);
			assertLeavesDocumentToHtml(shell, files);
			const onError = (error: Error) => delivery.onError(error, { retriesInBrowser: false });
			return { ...result, frames: dropDocumentElements(frames, files, onError) };
		},
		documentAttributes: () => (router ? { [ECO_DOCUMENT_OWNER_ATTRIBUTE]: ROUTER_OWNER } : undefined),
		wrapContent,
		transformDocumentHtml: assertDocumentHead,
		composePage: ({ page, layouts }) => {
			if (!isSolid(page.component) || !layouts.every(({ component }) => isSolid(component))) return undefined;
			const { tracked, findUnread } = trackChildren(layouts);
			const view = composeView(page, tracked, persistsLayouts ? renderOutlet : undefined);
			const component = Object.assign(() => view(), { config: page.component.config }) as unknown as EcoComponent;
			composedPages.set(component, {
				page: page.component,
				payload: { props: page.props, layouts: layouts.map(({ props }) => props ?? {}) },
			});
			return {
				component,
				props: {},
				findLayoutWithoutChildren: () => {
					const layout = findUnread();
					return layout && LayoutChildrenNotRenderedError.forLayout(layout.component, page.component);
				},
			};
		},
		collectPageBrowserGraphContribution: async ({ file, pageModule }) => {
			const page = pageModule.default as EcoComponent;
			const roots = hydratePages
				? [{ file: page.config?.identity?.file ?? file, isRouted: router !== undefined }]
				: [];
			return { dependencies: await createRootAssets(appConfig, roots, BOOTSTRAPS) };
		},
		isolatesIsland: () => true,
		buildIslandClientAssets: async (plan) => {
			const dependencies = [...(await createIslandAssets(plan)), ...plan.lazyClientEntries];
			if (dependencies.length === 0) return { processedAssets: [] };
			return {
				processedAssets: await assetResolver.processDependencies(dependencies, assetProcessingIntegration),
			};
		},
		collectAppBrowserClientBuildEntries: async (plan) => {
			const islandEntries = selectHydrationIslandEntries(plan, SOLID_PLUGIN_NAME);
			const islandAssets = await createRootAssets(appConfig, islandEntries.map(toRootSource), BOOTSTRAPS);
			if (!hydratePages && islandEntries.length === 0) {
				return [];
			}
			const islandFiles = new Set(islandEntries.map(({ file }) => file));
			const mdxFiles = new Set(
				(plan.sourceComponents ?? [])
					.map((component) => component.config?.identity)
					.filter(
						(identity): identity is NonNullable<typeof identity> =>
							identity?.integration === SOLID_PLUGIN_NAME &&
							isMdxFile(identity.file, mdxExtensions) &&
							!islandFiles.has(identity.file),
					)
					.map((identity) => identity.file),
			);
			const mdxAssets = [...mdxFiles].map((file) => createModuleEntryAsset(appConfig, file, BOOTSTRAP_SCRIPT_ID));
			return [...islandAssets, ...mdxAssets].map((dependency) => ({ dependency }));
		},
	};
};

const BaseRenderer = createIntegrationRenderer(SOLID_PLUGIN_NAME);

/**
 * Renders Solid Pages, Layouts and Components on the server.
 *
 * @remarks
 * A Component of another Integration leaves core's token in the tree, in an element the browser claims. Its children
 * may wait for async content, so core gets them as a markup node, whose HTML it reads once the render is done. A Solid
 * Component renders in place, unless it declares itself an Island and the tree around it does not hydrate.
 */
export class SolidRenderer extends BaseRenderer {
	constructor(options: IntegrationRendererOptions, settings: SolidRendererSettings = { hydratePages: true }) {
		super({ ...options, hooks: (factoryOptions) => createHooks(settings, factoryOptions) });
	}

	protected override createForeignChildRuntime(
		options: Parameters<InstanceType<typeof BaseRenderer>['createForeignChildRuntime']>[0],
	) {
		const queue = super.createForeignChildRuntime(options);
		return {
			interceptForeignChild: (input: ForeignChildInterceptionInput) => {
				const isOwn = !input.targetIntegration || input.targetIntegration === SOLID_PLUGIN_NAME;
				if (isOwn && rendersInPlace(input, options.renderInput)) return { kind: 'inline' as const };
				const { props } = input;
				const own = Object.fromEntries(
					Object.keys(props).flatMap((name) => (name === 'children' ? [] : [[name, props[name]]])),
				);
				const subtree = !isOwn && 'children' in props ? openForeignSubtree(() => props.children) : undefined;
				const children = subtree && {
					nodeType: 11,
					get outerHTML() {
						return subtree.readChildren();
					},
				};
				const result = queue.interceptForeignChild({
					...input,
					props: children ? { ...own, children } : own,
				});
				if (!result || !('kind' in result) || result.kind !== 'resolved') {
					return isOwn ? { kind: 'inline' as const } : result;
				}
				const html = result.value as string;
				return { kind: 'resolved' as const, value: subtree ? subtree.wrap(html) : foreignSubtree(html) };
			},
		};
	}
}
