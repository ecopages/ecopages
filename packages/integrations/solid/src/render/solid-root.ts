import { buildIslandHostAttributes, type ComponentIdentity, type EcoComponent } from '@ecopages/core';
import type { ClientRouterOptions } from '@ecopages/core/client';
import {
	type BrowserImport,
	type ComponentRenderInput,
	findLostInJson,
	type IntegrationRuntimeContext,
	isDevelopmentRuntime,
	resolveBrowserImport,
} from '@ecopages/core/integration';
import { createComponent, NoHydration } from '@solidjs/web';
import { renderPart } from '../compose-view.ts';
import { createLazyModules, type LazyModules } from './lazy-modules.ts';
import { isRootOfDocument, resolveModuleEntryImport, resolveRootModuleUrl } from '../root/root-assets.ts';
import { renderRootElement, type Root, type RootPayload } from '../root/root-element.ts';
import { COLLECTION_ENTRY_PREFIX, SOLID_PLUGIN_NAME } from '../solid.constants.ts';
import { foreignSubtree, markup } from '../solid-internals/server-markup.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** A Page the renderer composed with its Layouts: the root names the Page, not the composition around it. */
export type ComposedPageRoot = { page: EcoComponent; payload: RootPayload };

/** A view to render, and the markup around it: the root element of a view the browser hydrates. */
export type PreparedView = {
	view: () => unknown;
	open: string;
	close: string;
	hydrates: boolean;
	/** Only for a root: a view the browser never renders loads no module there. */
	lazy?: LazyModules;
	/** Whether the root element is an Island Host. */
	isIsland?: true;
	/** The attributes that make the root element an Island Host, for a Component with an instance id. */
	hostAttributes?: Record<string, string>;
};

/**
 * Fails a root whose props the browser would not get as the server had them: a declared Island always, another root in
 * development.
 *
 * @remarks
 * Production does not look through the props of every request: it hydrates with what JSON keeps of them.
 */
function assertPropsReachBrowser(component: EcoComponent, { props, layouts = [] }: RootPayload): void {
	if (!component.config?.island && !isDevelopmentRuntime()) return;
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

async function resolveCollectionEntry(app: AppConfig, file: string): Promise<BrowserImport> {
	const entry = await resolveModuleEntryImport(app, file);
	if (entry) return entry;
	throw new Error(
		`[ecopages] The browser build has no entry for the Solid MDX file ${file}. Return getEntryDependencies(slug) from the Page's dependencies hook so the build emits its browser module for hydration.`,
	);
}

function resolveLazyEntry(app: AppConfig, id: string): BrowserImport | Promise<BrowserImport> {
	if (!id.startsWith(COLLECTION_ENTRY_PREFIX)) return resolveBrowserImport(app, id);
	return resolveCollectionEntry(app, id.slice(COLLECTION_ENTRY_PREFIX.length));
}

const lazyModulesOf = (app: AppConfig, options: { preload: boolean }): LazyModules =>
	createLazyModules((id) => resolveLazyEntry(app, id), options);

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
	return { view, open: '', close: '', hydrates: false };
}

/** A Component another Integration rendered around: its children come as HTML, and the browser keeps them. */
function prepareIsland(
	app: AppConfig,
	input: ComponentRenderInput,
	root: Omit<Root, 'kind' | 'payload'>,
): PreparedView {
	const { children: _, ...props } = input.props;
	const children = readServerChildren(input);
	const hasChildren = children !== undefined;
	const readChildren = hasChildren ? () => foreignSubtree(children) : undefined;
	const payload: RootPayload = { props, ...(hasChildren && { hasChildren }) };
	const { island } = input.component.config ?? {};
	const componentInstanceId = input.integrationContext?.componentInstanceId;
	const hostAttributes = componentInstanceId
		? buildIslandHostAttributes({ integrationName: SOLID_PLUGIN_NAME, componentInstanceId })
		: undefined;
	return {
		isIsland: true,
		hostAttributes,
		hydrates: true,
		lazy: lazyModulesOf(app, { preload: typeof island !== 'object' }),
		view: () => renderPart({ component: input.component, props }, readChildren),
		...renderRootElement(
			{ ...root, kind: 'component', payload },
			{ trigger: typeof island === 'object' ? island : undefined, host: hostAttributes },
		),
	};
}

/**
 * Prepares a Component that hydrates: a root when the app has a browser module for it, and HTML otherwise.
 *
 * @remarks
 * A declared `island` component must have a built browser module in production instead of silently downgrading to
 * static HTML. Non-island components that no document of the app shows as an island have no production browser module
 * and render as static HTML. The dev server has a URL for every file, so there such a Component gets a root, but takes
 * any prop, as in production.
 */
async function prepareComponent(
	app: AppConfig,
	input: ComponentRenderInput,
	{ file, id: componentId }: ComponentIdentity,
	renderId: string,
): Promise<PreparedView> {
	const { component } = input;
	const { children: _, ...props } = input.props;
	const moduleUrl = await resolveRootModuleUrl(app, file);
	if (!moduleUrl && component.config?.island) {
		throw new Error(
			`[ecopages] The Solid island in ${file} has no built browser module. Import it from app.ts, an Endpoint, or a Page so \`ecopages build\` includes it.`,
		);
	}
	if (component.config?.island || isRootOfDocument(app, file)) assertPropsReachBrowser(component, { props });
	return moduleUrl ? prepareIsland(app, input, { moduleUrl, componentId, renderId }) : prepareStatic(input);
}

/**
 * Prepares what one render of the document needs.
 *
 * @remarks
 * What does not hydrate is static, as is a Layout that is not in one render with the Page.
 *
 * @param options.router - The options of the client router that runs the Page.
 * @throws When a Page has no browser module, so it could never hydrate, and when JSON does not keep the props of a root:
 * see {@link assertPropsReachBrowser}.
 */
export async function prepareView(
	app: AppConfig,
	input: ComponentRenderInput,
	renderId: string,
	{ composed, router }: { composed?: ComposedPageRoot; router?: ClientRouterOptions },
): Promise<PreparedView> {
	const component = composed?.page ?? input.component;
	const identity = component.config?.identity;
	if (!identity || !input.hydrates) return prepareStatic(input);
	if (!input.documentPart) return prepareComponent(app, input, identity, renderId);
	if (input.documentPart !== 'page') return prepareStatic(input);
	const { file, id: componentId } = identity;
	const moduleUrl = await resolveRootModuleUrl(app, file);
	if (!moduleUrl) throw new Error(`[ecopages] The Solid Page ${file} has no browser module to hydrate it.`);
	const payload = composed?.payload ?? { props: input.props };
	assertPropsReachBrowser(component, payload);
	return {
		hydrates: true,
		lazy: lazyModulesOf(app, { preload: true }),
		view: () => renderPart({ component: input.component, props: input.props }),
		...renderRootElement({ kind: 'page', moduleUrl, componentId, renderId, payload }, { router }),
	};
}
