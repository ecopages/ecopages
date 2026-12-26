import type { EcoComponent, EcoPageFile } from '@ecopages/core';
import type { ComponentRenderInput, LateFrame, RenderDelivery, RouteRendererBody } from '@ecopages/core/integration';
import {
	createIntegrationRenderer,
	type IntegrationRendererHookFactory,
	type IntegrationRendererHookFactoryOptions,
	type IntegrationRendererOptions,
} from '@ecopages/core/integration';
import { createMarkupNodeLike, isKeyedJsxValue, type JsxRenderable } from '@ecopages/jsx';
import { jsx } from '@ecopages/jsx/jsx-runtime';
import {
	renderReveal,
	renderToStream,
	renderToString,
	renderToStringAsync,
	withServerCustomElementRenderHook,
	type AsyncRenderOptions,
	type StreamChunk,
} from '@ecopages/jsx/server';
import {
	isMdxFile,
	normalizeMdxPageModule,
	type AsyncEcoComponent,
	type EcopagesJsxMdxPageModule,
} from './ecopages-jsx-mdx.ts';
import { EcopagesJsxRadiantSsrPolicy } from './ecopages-jsx-radiant-ssr-policy.ts';
import { CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES, requireAppRuntime } from '@ecopages/core/integration';
import type { EcopagesJsxRendererConfig } from './ecopages-jsx.types.ts';
import { ECOPAGES_JSX_PLUGIN_NAME } from './ecopages-jsx.constants.ts';

export type { EcopagesJsxRendererConfig } from './ecopages-jsx.types.ts';

/**
 * Creates the Ecopages JSX renderer for one Integration configuration: an {@link EcopagesJsxRenderer} whose hooks
 * follow `jsxConfig`.
 */
export function createEcopagesJsxRenderer(jsxConfig: EcopagesJsxRendererConfig = {}): typeof EcopagesJsxRenderer {
	const hooks = createEcopagesJsxRendererHookFactory(jsxConfig);
	return class ConfiguredEcopagesJsxRenderer extends EcopagesJsxRenderer {
		constructor(options: IntegrationRendererOptions) {
			super({ ...options, hooks });
		}
	};
}

/** Creates JSX renderer hooks that can also configure a custom renderer subclass. */
export function createEcopagesJsxRendererHookFactory(
	jsxConfig: EcopagesJsxRendererConfig = {},
): IntegrationRendererHookFactory {
	const mdxExtensions = jsxConfig.mdxExtensions ?? ['.mdx'];
	const ownership = jsxConfig.hmrOwnership;
	const inOwnershipScope = async <T>(render: () => Promise<T>): Promise<T> =>
		ownership ? await ownership.withScope(render) : await render();

	return ({ appConfig, createSsrScriptPreloader }: IntegrationRendererHookFactoryOptions) => {
		const radiantSsrPolicy = new EcopagesJsxRadiantSsrPolicy(jsxConfig.radiantSsrEnabled ?? false);
		const ssrScriptPreloader = jsxConfig.radiantSsrEnabled
			? createSsrScriptPreloader({
					cacheScope: CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES.ecopagesJsx,
					integrationName: ECOPAGES_JSX_PLUGIN_NAME,
					logLabel: 'ecopages-jsx',
				})
			: undefined;

		const withCustomElementRenderHook = async <T>(render: () => T): Promise<T> =>
			await radiantSsrPolicy.withRuntime(() =>
				withServerCustomElementRenderHook(
					({
						instance,
						applyChildren,
					}: {
						instance?: unknown;
						tagName: string;
						applyChildren?: () => void;
					}) =>
						instance ? radiantSsrPolicy.renderIntrinsicElementMarkup(instance, applyChildren) : undefined,
					render,
					{ ownsChildren: true },
				),
			);

		const renderJsx = async (value: JsxRenderable): Promise<string> =>
			await withCustomElementRenderHook(() => renderToString(value));

		const normalizeForeignChildProps = (input: {
			component: EcoComponent;
			targetIntegration?: string;
			props: Record<string, unknown>;
		}): Record<string, unknown> => {
			if (!input.targetIntegration || input.targetIntegration === ECOPAGES_JSX_PLUGIN_NAME) {
				return input.props;
			}

			return normalizeForeignChildren(input.component, input.props);
		};

		/**
		 * Prepares what the Component of `input` needs and runs `render` on its view.
		 *
		 * @remarks
		 * The view calls the Component inside the render, because components run when their element is created.
		 */
		const renderView = async <T>(
			input: ComponentRenderInput,
			render: (view: () => JsxRenderable | Promise<JsxRenderable>) => T,
		): Promise<Awaited<T>> => {
			await radiantSsrPolicy.prepareRuntime();
			await ssrScriptPreloader?.preloadSsrScripts([input.component]);

			return await inOwnershipScope(async () => {
				if (typeof input.component !== 'function') {
					throw new TypeError('JSX renderer expected a callable component.');
				}
				const component = input.component as AsyncEcoComponent<Record<string, unknown>>;
				const props =
					input.children === undefined
						? input.props
						: {
								...input.props,
								children:
									typeof input.children === 'string'
										? createMarkupNodeLike(input.children)
										: input.children,
							};
				const output = await withCustomElementRenderHook(() => render(() => component(props)));

				ownership?.record([input.component], requireAppRuntime(appConfig).sourceKeys);

				return output;
			});
		};

		return {
			beforeImportPageModule: async () => await radiantSsrPolicy.prepareRuntime(),
			normalizePageModule: <TPageModule extends EcoPageFile>(file: string, module: TPageModule): TPageModule =>
				isMdxFile(file, mdxExtensions)
					? (normalizeMdxPageModule(file, module as EcopagesJsxMdxPageModule) as TPageModule)
					: module,
			beforeRender: async () => await radiantSsrPolicy.prepareRuntime(),
			renderComponent: async (input: ComponentRenderInput) => {
				const { delivery } = input as ComponentRenderInput & { delivery?: RenderDelivery };
				const html = await renderView(input, (view) =>
					delivery ? renderWithinTimeLimit(view, delivery) : renderToStringAsync(view),
				);

				return { html, canAttachAttributes: true, integrationName: ECOPAGES_JSX_PLUGIN_NAME };
			},
			streamComponent: async (input: ComponentRenderInput, delivery: RenderDelivery) => {
				const { shell, chunks } = await renderView(input, (view) => {
					const { signal } = delivery;
					if (signal.aborted) {
						return { shell: renderWithinTimeLimit(view, delivery), chunks: NO_CHUNKS };
					}
					return renderToStream(view, {
						signal,
						onError: reportTo(delivery),
						idPrefix: delivery.renderId,
					});
				});

				return {
					shell: await shell,
					frames: toLateFrames(chunks, delivery.nonce),
					canAttachAttributes: true,
					integrationName: ECOPAGES_JSX_PLUGIN_NAME,
				};
			},
			renderQueuedChildren: async (children, _runtimeContext, resolveTokens) => {
				if (children === undefined) {
					return {};
				}

				const html = typeof children === 'string' ? children : await renderJsx(children as JsxRenderable);
				return { html: await resolveTokens(html) };
			},
			wrapContent: (content, { tag, attributes }) =>
				jsx(tag, { ...attributes, children: content as JsxRenderable }),
			normalizeForeignChildProps: (input) => normalizeForeignChildProps(input),
			renderRoute: async (options, render): Promise<RouteRendererBody> =>
				await inOwnershipScope(async () => {
					const body = await render();
					ownership?.record(
						[
							options.Page,
							options.Layout,
							options.HtmlTemplate,
							...(options.pageDependencyComponents ?? []),
						],
						requireAppRuntime(appConfig).sourceKeys,
					);
					return body;
				}),
		};
	};
}

/** The Ecopages JSX renderer with the default configuration: no Radiant SSR, `.mdx` MDX Pages. */
export const EcopagesJsxRenderer = createIntegrationRenderer<JsxRenderable>(
	ECOPAGES_JSX_PLUGIN_NAME,
	createEcopagesJsxRendererHookFactory({}),
);

export type EcopagesJsxRenderer = InstanceType<typeof EcopagesJsxRenderer>;

/** The content of a render that can send nothing late. */
const NO_CHUNKS: AsyncIterable<StreamChunk> = {
	[Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }),
};

/** Reports a failed boundary to core. */
function reportTo(delivery: RenderDelivery): AsyncRenderOptions['onError'] {
	return (error) => delivery.onError(error, { retriesInBrowser: false });
}

/**
 * Renders a finished view, which follows the route's signal only once it has waited for a task.
 *
 * @remarks
 * Reading {@link RenderDelivery.signal} starts core's time limit, so a render that waits for nothing does not read it.
 * `@ecopages/jsx` also rejects a render given an aborted signal, one that waits for nothing included. A render that
 * starts after the limit, such as a Layout after a slow Page, gets the task to produce what is ready, and boundaries
 * still pending then fail with the route's reason.
 */
async function renderWithinTimeLimit(
	view: () => JsxRenderable | Promise<JsxRenderable>,
	delivery: RenderDelivery,
): Promise<string> {
	const controller = new AbortController();
	let followed: AbortSignal | undefined;
	const abort = () => controller.abort(followed?.reason);
	const timer = setTimeout(() => {
		followed = delivery.signal;
		if (followed.aborted) abort();
		else followed.addEventListener('abort', abort, { once: true });
	});

	try {
		return await renderToStringAsync(view, {
			signal: controller.signal,
			onError: reportTo(delivery),
			idPrefix: delivery.renderId,
		});
	} finally {
		clearTimeout(timer);
		followed?.removeEventListener('abort', abort);
	}
}

/** Each boundary's content as a late frame, with the markup and script that put it in place of its fallback. */
async function* toLateFrames(chunks: AsyncIterable<StreamChunk>, nonce: string | undefined): AsyncIterable<LateFrame> {
	for await (const { id, html } of chunks) {
		const { before, after } = renderReveal(id, { nonce });
		yield { before, html, after };
	}
}

/**
 * Serializes the children passed to a Foreign Child, which the other Integration could not render.
 *
 * @remarks
 * It runs before the render waits for anything, so async content cannot be placed there.
 *
 * @throws When the children cannot be serialized, naming the Foreign Child.
 */
function normalizeForeignChildren(component: EcoComponent, props: Record<string, unknown>): Record<string, unknown> {
	const children = props.children;
	if (children === undefined || typeof children === 'string') {
		return props;
	}

	try {
		const markup = serializeForeignChildren(children);
		return markup === undefined ? props : { ...props, children: markup };
	} catch (cause) {
		const reason = cause instanceof Error ? cause.message : String(cause);
		throw new Error(
			`[ecopages] Cannot render the children of the Foreign Child declared in ${component.config?.identity?.file}. An async component or <Loading> cannot be passed to it; put it around the Foreign Child. ${reason}`,
			{ cause },
		);
	}
}

/**
 * The markup of `children`, or `undefined` for a value to pass on as it is.
 *
 * @remarks
 * A promise is refused before it settles, so nothing else handles its rejection, which would end the process. Other
 * thenables are left alone, since calling `then` can start their work.
 */
function serializeForeignChildren(children: unknown): string | undefined {
	if (isThenable(children)) {
		if (children instanceof Promise) children.catch(() => {});
		throw new TypeError('The children are async.');
	}

	if (typeof children === 'object' && children !== null && 'nodeType' in children && 'outerHTML' in children) {
		return typeof children.outerHTML === 'string' ? children.outerHTML : undefined;
	}

	return isJsxSerializableForeignChild(children) ? renderToString(children as JsxRenderable) : undefined;
}

function isThenable(value: unknown): boolean {
	return typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';
}

function isJsxSerializableForeignChild(children: unknown): boolean {
	if (Array.isArray(children) || isKeyedJsxValue(children)) {
		return true;
	}

	if (children === null || typeof children !== 'object') {
		return false;
	}

	if ('$$typeof' in children || Symbol.iterator in children) {
		return true;
	}

	return 'strings' in children && Array.isArray((children as { strings: unknown }).strings);
}
