import type { EcoPageFile } from '@ecopages/core';
import type { ComponentRenderInput, RouteRendererBody } from '@ecopages/core/integration';
import {
	createIntegrationRenderer,
	type IntegrationRendererHookFactory,
	type IntegrationRendererHookFactoryOptions,
	type IntegrationRendererOptions,
} from '@ecopages/core/integration';
import { createMarkupNodeLike, type JsxRenderable } from '@ecopages/jsx';
import { renderToString, withServerCustomElementRenderHook } from '@ecopages/jsx/server';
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
			targetIntegration?: string;
			props: Record<string, unknown>;
		}): Record<string, unknown> => {
			if (!input.targetIntegration || input.targetIntegration === ECOPAGES_JSX_PLUGIN_NAME) {
				return input.props;
			}

			return normalizeForeignChildren(input.props);
		};

		return {
			beforeImportPageModule: async () => await radiantSsrPolicy.prepareRuntime(),
			normalizePageModule: <TPageModule extends EcoPageFile>(file: string, module: TPageModule): TPageModule =>
				isMdxFile(file, mdxExtensions)
					? (normalizeMdxPageModule(file, module as EcopagesJsxMdxPageModule) as TPageModule)
					: module,
			beforeRender: async () => await radiantSsrPolicy.prepareRuntime(),
			renderComponent: async (input: ComponentRenderInput) => {
				await radiantSsrPolicy.prepareRuntime();
				await ssrScriptPreloader?.preloadSsrScripts([input.component]);

				return await inOwnershipScope(async () => {
					if (typeof input.component !== 'function') {
						throw new TypeError('JSX renderer expected a callable component.');
					}
					const component = input.component as AsyncEcoComponent<Record<string, unknown>>;
					const componentProps =
						input.children === undefined
							? input.props
							: {
									...input.props,
									children:
										typeof input.children === 'string'
											? createMarkupNodeLike(input.children)
											: input.children,
								};
					const content = await withCustomElementRenderHook(() => component(componentProps));
					const html = await renderJsx(content);

					ownership?.record([input.component], requireAppRuntime(appConfig).sourceKeys);

					return {
						html,
						canAttachAttributes: true,
						integrationName: ECOPAGES_JSX_PLUGIN_NAME,
					};
				});
			},
			renderQueuedChildren: async (children, _runtimeContext, resolveTokens) => {
				if (children === undefined) {
					return {};
				}

				const html = typeof children === 'string' ? children : await renderJsx(children as JsxRenderable);
				return { html: await resolveTokens(html) };
			},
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

function normalizeForeignChildren(props: Record<string, unknown>): Record<string, unknown> {
	if (!('children' in props)) {
		return props;
	}

	const children = props.children;
	if (children === undefined || typeof children === 'string') {
		return props;
	}

	if (
		typeof children === 'object' &&
		children !== null &&
		'nodeType' in children &&
		typeof (children as { nodeType: unknown }).nodeType === 'number' &&
		'outerHTML' in children &&
		typeof (children as { outerHTML: unknown }).outerHTML === 'string'
	) {
		return {
			...props,
			children: (children as { outerHTML: string }).outerHTML,
		};
	}

	if (isJsxSerializableForeignChild(children)) {
		return {
			...props,
			children: renderToString(children as JsxRenderable),
		};
	}

	return props;
}

function isJsxSerializableForeignChild(children: unknown): boolean {
	if (Array.isArray(children)) {
		return true;
	}

	if (children === null || typeof children !== 'object') {
		return false;
	}

	if ('$$typeof' in children) {
		return true;
	}

	return 'strings' in children && Array.isArray((children as { strings: unknown }).strings);
}
