import type { EcoComponent } from '@ecopages/core';
import {
	type ComponentRenderInput,
	findLostInJson,
	type IntegrationRuntimeContext,
	isDevelopmentRuntime,
} from '@ecopages/core/integration';
import { createComponent, NoHydration } from '@solidjs/web';
import { renderPart } from '../compose-view.ts';
import { isRootOfDocument, resolveRootModuleUrl } from '../root/root-assets.ts';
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

/**
 * Fails, in development, a root whose props the browser would not get as the server had them.
 *
 * @remarks
 * Production does not look through the props of every request: it hydrates with what JSON keeps of them.
 */
function assertPropsReachBrowser(component: EcoComponent, { props, layouts = [] }: RootPayload): void {
	if (!isDevelopmentRuntime()) return;
	const { identity, layouts: layoutComponents = [] } = component.config ?? {};
	const parts = [
		{ props, file: identity?.file },
		...layouts.map((layoutProps, index) => ({
			props: layoutProps,
			file: layoutComponents[index]?.config?.identity?.file,
		})),
	];
	for (const part of parts) {
		const lost = findLostInJson(part.props, 'props');
		if (!lost) continue;
		throw new Error(
			`[ecopages] ${part.file ?? 'A Solid component'} got ${lost.what} as ${lost.path}, which JSON does not keep, so the browser would hydrate with other props than the server rendered. Pass strings, finite numbers, booleans, null, and plain objects or arrays of them.`,
		);
	}
}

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
	const payload: RootPayload = { props, ...(hasChildren && { hasChildren }) };
	return {
		isIsland: true,
		view: () => renderPart({ component: input.component, props }, readChildren),
		...renderRootElement({ ...root, kind: 'component', payload }),
	};
}

/**
 * Prepares what one render of the document needs.
 *
 * @remarks
 * A Layout or Html template that is not in one render with the Page is static, and so is a Component that no
 * document of the app shows as an island, such as one only `ctx.renderPartial` renders: the production build has no
 * browser module for it. The dev server has one for every file, so there such a Component gets a root, but takes any
 * prop, as in production.
 *
 * @throws When a Page has no browser module, so it could never hydrate, and in development when JSON does not keep the
 * props of a root.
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
	if (!isPage) {
		if (!moduleUrl) return prepareStatic(input);
		const { children: _, ...props } = input.props;
		if (isRootOfDocument(app, file)) assertPropsReachBrowser(component, { props });
		return prepareIsland(input, { moduleUrl, componentId, renderId });
	}
	if (!moduleUrl) throw new Error(`[ecopages] The Solid Page ${file} has no browser module to hydrate it.`);
	const payload = composed?.payload ?? { props: input.props };
	assertPropsReachBrowser(component, payload);
	return {
		view: () => renderPart({ component: input.component, props: input.props }),
		...renderRootElement({ kind: 'page', moduleUrl, componentId, renderId, payload }),
	};
}
