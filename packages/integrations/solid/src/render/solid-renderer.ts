import type { EcoComponent } from '@ecopages/core';
import {
	type ComponentRenderInput,
	createIntegrationRenderer,
	type IntegrationRendererHookFactory,
	LayoutChildrenNotRenderedError,
} from '@ecopages/core/integration';
import { composeView, type ViewPart } from '../compose-view.ts';
import { createRootAssets, type RootBootstrap } from '../root/root-assets.ts';
import { BOOTSTRAP_PACKAGE, BOOTSTRAP_SCRIPT_ID, SOLID_PLUGIN_NAME } from '../solid.constants.ts';
import { renderFinished } from './finished-render.ts';
import { type ComposedPageRoot, prepareView } from './solid-root.ts';
import { streamView } from './streamed-render.ts';

const BOOTSTRAP: RootBootstrap = { importPath: BOOTSTRAP_PACKAGE, scriptId: BOOTSTRAP_SCRIPT_ID };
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

let rendersOutsideRoutes = 0;

const createHooks: IntegrationRendererHookFactory = ({ appConfig }) => {
	const composedPages = new WeakMap<EcoComponent, ComposedPageRoot>();

	const prepare = async (input: ComponentRenderInput) => {
		const renderId = `${input.delivery?.renderId ?? `eco-solid-${++rendersOutsideRoutes}`}-`;
		return { renderId, ...(await prepareView(appConfig, input, renderId, composedPages.get(input.component))) };
	};

	return {
		renderComponent: async (input) => {
			const { view, renderId, open, close } = await prepare(input);
			const html = await renderFinished({ view, renderId, delivery: input.delivery });
			return { ...RESULT, html: `${open}${html}${close}` };
		},
		streamComponent: async (input, delivery) => {
			const { view, renderId, open, close } = await prepare({ ...input, delivery });
			const isDocument = input.documentPart === 'html';
			const { shell, frames } = await streamView({ view, renderId, delivery, isDocument });
			return { ...RESULT, shell: `${open}${shell}${close}`, frames };
		},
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
			const page = pageModule.default as EcoComponent | undefined;
			return {
				dependencies: await createRootAssets(appConfig, [page?.config?.identity?.file ?? file], BOOTSTRAP),
			};
		},
	};
};

/** Renders Solid Pages, Layouts and Components on the server. */
export class SolidRenderer extends createIntegrationRenderer(SOLID_PLUGIN_NAME, createHooks) {}
