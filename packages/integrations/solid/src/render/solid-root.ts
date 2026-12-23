import type { EcoComponent } from '@ecopages/core';
import type { ComponentRenderInput, IntegrationRuntimeContext } from '@ecopages/core/integration';
import { createComponent, NoHydration } from '@solidjs/web';
import { renderPart } from '../compose-view.ts';
import { resolveRootModuleUrl } from '../root/root-assets.ts';
import { renderRootElement, type Root, type RootPayload } from '../root/root-element.ts';
import { foreignSubtree, markup } from '../solid-internals/server-markup.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** A Page the renderer composed with its Layouts: the root names the Page, not the composition around it. */
export type ComposedPageRoot = { page: EcoComponent; payload: RootPayload };

/** A view to render, and the markup around it: the root element of a view the browser hydrates. */
export type PreparedView = {
	view: () => unknown;
	open: string;
	close: string;
	/** Whether the root element is an Island Host. */
	isIsland?: true;
};

/** Children another Integration rendered, or none. */
function readServerChildren({ props, children }: ComponentRenderInput): string | undefined {
	const value = children ?? props.children;
	return value === undefined || value === null ? undefined : String(value);
}

/** A view the browser never renders. */
function prepareStatic(input: ComponentRenderInput): PreparedView {
	const children = readServerChildren(input);
	const part = { component: input.component, props: input.props };
	const view = () =>
		createComponent(NoHydration, {
			get children() {
				return renderPart(part, children === undefined ? undefined : () => markup(children)) as never;
			},
		});
	return { view, open: '', close: '' };
}

/** A Component another Integration rendered around: its children come as HTML, and the browser keeps them. */
function prepareIsland(input: ComponentRenderInput, root: Omit<Root, 'kind' | 'payload'>): PreparedView {
	const { children: _, ...props } = input.props;
	const children = readServerChildren(input);
	const hasChildren = children !== undefined;
	const readChildren = hasChildren ? () => foreignSubtree(children) : undefined;
	return {
		isIsland: true,
		view: () => renderPart({ component: input.component, props }, readChildren),
		...renderRootElement({ ...root, kind: 'component', payload: { props, ...(hasChildren && { hasChildren }) } }),
	};
}

/**
 * Prepares what one render of the document needs.
 *
 * @remarks
 * A Layout or Html template that is not in one render with the Page is static, and so is a Component that no
 * document of the app shows as an island, such as one only `ctx.renderPartial` renders: the production build has no
 * browser module for it. The dev server has one for every file, so there such a Component gets a root.
 *
 * @throws When a Page has no browser module, so it could never hydrate.
 */
export async function prepareView(
	app: AppConfig,
	input: ComponentRenderInput,
	renderId: string,
	composed: ComposedPageRoot | undefined,
): Promise<PreparedView> {
	const isPage = input.documentPart === 'page';
	const component = composed?.page ?? input.component;
	const identity = component.config?.identity;
	if (!identity || (input.documentPart && !isPage)) return prepareStatic(input);
	const { file, id: componentId } = identity;
	const moduleUrl = await resolveRootModuleUrl(app, file);
	if (!isPage) return moduleUrl ? prepareIsland(input, { moduleUrl, componentId, renderId }) : prepareStatic(input);
	if (!moduleUrl) throw new Error(`[ecopages] The Solid Page ${file} has no browser module to hydrate it.`);
	const payload = composed?.payload ?? { props: input.props };
	return {
		view: () => renderPart({ component: input.component, props: input.props }),
		...renderRootElement({ kind: 'page', moduleUrl, componentId, renderId, payload }),
	};
}
