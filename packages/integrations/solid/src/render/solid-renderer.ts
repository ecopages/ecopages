import { buildIslandHostAttributes, type EcoComponent } from '@ecopages/core';
import {
	type ComponentRenderInput,
	type ForeignChildInterceptionInput,
	createIntegrationRenderer,
	type IntegrationRendererHookFactory,
	type IntegrationRendererOptions,
	LayoutChildrenNotRenderedError,
	type PageClientPlan,
	selectHydrationIslandEntries,
} from '@ecopages/core/integration';
import { isHydratable } from 'solid-js';
import { composeView, type ViewPart } from '../compose-view.ts';
import { createRootAssets, type RootBootstraps, type RootSource } from '../root/root-assets.ts';
import { rejectHeadTags } from '../solid-internals/head-tags.ts';
import { foreignSubtree, openForeignSubtree } from '../solid-internals/server-markup.ts';
import {
	BOOTSTRAP_PACKAGE,
	BOOTSTRAP_SCRIPT_ID,
	DEVELOPMENT_BOOTSTRAP_PACKAGE,
	DEVELOPMENT_LATE_BOOTSTRAP_PACKAGE,
	LATE_BOOTSTRAP_PACKAGE,
	LATE_BOOTSTRAP_SCRIPT_ID,
	SOLID_PLUGIN_NAME,
} from '../solid.constants.ts';
import { assertDocumentHead, assertLeavesDocumentToHtml, dropDocumentElements } from './document-elements.ts';
import { renderFinished } from './finished-render.ts';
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
};
const RESULT = { canAttachAttributes: true, integrationName: SOLID_PLUGIN_NAME };

function isSolid({ config }: EcoComponent): boolean {
	return (config?.integration ?? config?.identity?.integration) === SOLID_PLUGIN_NAME;
}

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

/**
 * The Islands that may get a root of their own.
 *
 * @remarks
 * A Page that hydrates renders its declared Islands in place, except in the children it gives to a Component of another
 * Integration: those are HTML in the browser. The plan does not tell which Islands are there, so with such a Component
 * it keeps them all.
 */
function selectIslands(plan: PageClientPlan, hydratesPages: boolean): RootSource[] {
	const hasStaticChildren =
		!hydratesPages || plan.islandEntries.some(({ integrationName }) => integrationName !== SOLID_PLUGIN_NAME);
	return selectHydrationIslandEntries(plan, SOLID_PLUGIN_NAME)
		.filter(({ declared }) => !declared || hasStaticChildren)
		.map(({ file, component }) => ({ file, isLate: typeof component.config?.island === 'object' }));
}

/** @throws When an Island of a Solid tree got children, which would not be in the browser. */
function assertNoChildren({ component, props }: ForeignChildInterceptionInput): void {
	if (props.children === undefined) return;
	throw new Error(
		`[ecopages] The island in ${component.config?.identity?.file ?? 'an unknown file'} got children, and an island in a Solid tree takes none: they would not be in the browser. Render them inside the island, or make only the interactive part of it the island.`,
	);
}

export type SolidRendererSettings = {
	/** Whether the browser hydrates the Pages. Without it they are HTML, and only Islands hydrate. */
	hydratesPages: boolean;
};

let rendersOutsideRoutes = 0;

const createHooks = (
	{ hydratesPages }: SolidRendererSettings,
	{ appConfig, assetResolver, assetProcessingIntegration }: Parameters<IntegrationRendererHookFactory>[0],
): ReturnType<IntegrationRendererHookFactory> => {
	const composedPages = new WeakMap<EcoComponent, ComposedPageRoot>();

	const prepare = async (input: ComponentRenderInput) => {
		const renderId = `${input.delivery?.renderId ?? `eco-solid-${++rendersOutsideRoutes}`}-`;
		const prepared = await prepareView(appConfig, input, renderId, {
			composed: composedPages.get(input.component),
			hydratesPages,
		});
		const ownsHead = input.documentPart === 'html';
		return { ...prepared, renderId, view: ownsHead ? prepared.view : rejectHeadTags(prepared.view) };
	};

	const createIslandAssets = (plan: PageClientPlan) =>
		createRootAssets(appConfig, selectIslands(plan, hydratesPages), BOOTSTRAPS);

	return {
		renderComponent: async (input) => {
			const { view, renderId, open, close, isIsland } = await prepare(input);
			const componentInstanceId = input.integrationContext?.componentInstanceId;
			const html = await renderFinished({ view, renderId, delivery: input.delivery });
			if (input.documentPart === 'page') assertLeavesDocumentToHtml(html, getPageFiles(input.component));
			return {
				...RESULT,
				html: `${open}${html}${close}`,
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
			const { view, renderId, open, close } = await prepare({ ...input, delivery });
			const isDocument = input.documentPart === 'html';
			const { shell, frames } = await streamView({ view, renderId, delivery, isDocument });
			const result = { ...RESULT, shell: `${open}${shell}${close}`, frames };
			if (input.documentPart !== 'page') return result;
			const files = getPageFiles(input.component);
			assertLeavesDocumentToHtml(shell, files);
			const onError = (error: Error) => delivery.onError(error, { retriesInBrowser: false });
			return { ...result, frames: dropDocumentElements(frames, files, onError) };
		},
		transformDocumentHtml: assertDocumentHead,
		composePage: ({ page, layouts }) => {
			if (!isSolid(page.component) || !layouts.every(({ component }) => isSolid(component))) return undefined;
			const { tracked, findUnread } = trackChildren(layouts);
			const view = composeView(page, tracked);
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
			if (!hydratesPages) return undefined;
			const page = pageModule.default as EcoComponent | undefined;
			return {
				dependencies: await createRootAssets(
					appConfig,
					[{ file: page?.config?.identity?.file ?? file }],
					BOOTSTRAPS,
				),
			};
		},
		isolatesIsland: (input) => {
			if (isHydratable()) return false;
			assertNoChildren(input);
			return true;
		},
		buildIslandClientAssets: async (plan) => {
			const dependencies = [...(await createIslandAssets(plan)), ...plan.lazyClientEntries];
			if (dependencies.length === 0) return { processedAssets: [] };
			return {
				processedAssets: await assetResolver.processDependencies(dependencies, assetProcessingIntegration),
			};
		},
		collectAppBrowserClientBuildEntries: async (plan) =>
			(await createIslandAssets(plan)).map((dependency) => ({ dependency })),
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
	constructor(options: IntegrationRendererOptions, settings: SolidRendererSettings = { hydratesPages: true }) {
		super({ ...options, hooks: (factoryOptions) => createHooks(settings, factoryOptions) });
	}

	protected override createForeignChildRuntime(
		options: Parameters<InstanceType<typeof BaseRenderer>['createForeignChildRuntime']>[0],
	) {
		const queue = super.createForeignChildRuntime(options);
		return {
			interceptForeignChild: (input: ForeignChildInterceptionInput) => {
				const isOwn = !input.targetIntegration || input.targetIntegration === SOLID_PLUGIN_NAME;
				if (isOwn && !input.component.config?.island) return { kind: 'inline' as const };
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
