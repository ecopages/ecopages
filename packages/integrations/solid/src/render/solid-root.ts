import type { EcoComponent } from '@ecopages/core';
import type { ComponentRenderInput, IntegrationRuntimeContext } from '@ecopages/core/integration';
import { createComponent, NoHydration } from '@solidjs/web';
import { renderPart } from '../compose-view.ts';
import { resolveRootModuleUrl } from '../root/root-assets.ts';
import { renderRootElement, type RootPayload } from '../root/root-element.ts';
import { markup } from '../solid-internals/server-markup.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** A Page the renderer composed with its Layouts: the root names the Page, not the composition around it. */
export type ComposedPageRoot = { page: EcoComponent; payload: RootPayload };

/** A view to render, and the markup around it: the root element of a view the browser hydrates. */
export type PreparedView = { view: () => unknown; open: string; close: string };

/** Children another Integration rendered, or none. */
function readServerChildren({ props, children }: ComponentRenderInput): string | undefined {
	const value = children ?? props.children;
	return value === undefined || value === null ? undefined : String(value);
}

/**
 * A Layout or the Html template around a Page that is not in the same render: the browser never renders it.
 */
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

/** @throws When the Page has no browser module, so it could never hydrate. */
export async function prepareView(
	app: AppConfig,
	input: ComponentRenderInput,
	renderId: string,
	composed: ComposedPageRoot | undefined,
): Promise<PreparedView> {
	if (input.documentPart !== 'page') return prepareStatic(input);
	const page = composed?.page ?? input.component;
	const { file, id } = page.config?.identity ?? {};
	const moduleUrl = file && (await resolveRootModuleUrl(app, file));
	if (!moduleUrl || !id)
		throw new Error(`[ecopages] The Solid Page ${file ?? ''} has no browser module to hydrate it.`);
	const payload = composed?.payload ?? { props: input.props };
	return {
		view: () => renderPart({ component: input.component, props: input.props }),
		...renderRootElement({ kind: 'page', moduleUrl, componentId: id, renderId, payload }),
	};
}
