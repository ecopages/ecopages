/**
 * This module contains the Lit renderer hooks.
 * @module
 */
import type { EcoComponent, EcoFunctionComponent, EcoPagesElement, PageParams } from '@ecopages/core';
import type { ContentWrapper, RouteRenderResult, RouteRendererOptions } from '@ecopages/core/integration';
import {
	awaitForeignChildren,
	createIntegrationRenderer,
	type IntegrationRendererHookFactoryOptions,
	type IntegrationRendererOptions,
	waitForContent,
} from '@ecopages/core/integration';
import { CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES } from '@ecopages/core/integration';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import type { LitStaticRenderSession } from './lit-static-render-session.ts';
import { LIT_PLUGIN_NAME } from './lit.constants.ts';
import {
	injectLitRenderedChildren,
	LIT_COMPONENT_CHILDREN_SLOT_MARKER,
	normalizeLitHtml,
	renderLitCustomElementsInMarkup,
	renderLitValueToString,
} from './utils/lit-html-rendering.ts';

/**
 * The Lit renderer: every Lit Page renders in-process.
 *
 * @remarks
 * `ssr: true` preloads always use the in-process preloader, so a static export emits no browser bundle for them.
 */
export const LitRenderer = createIntegrationRenderer<EcoPagesElement>(
	LIT_PLUGIN_NAME,
	({ createSsrScriptPreloader }: IntegrationRendererHookFactoryOptions) => {
		const ssrScriptPreloader = createSsrScriptPreloader({
			cacheScope: CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES.lit,
			integrationName: LIT_PLUGIN_NAME,
			logLabel: 'lit',
		});

		return {
			transformDocumentHtml: normalizeLitHtml,
			renderCustomElements: renderLitCustomElementsInMarkup,
			renderComponent: async (input) => {
				await ssrScriptPreloader.preloadSsrScripts([input.component]);

				if (!isFunctionComponent(input.component)) {
					throw new TypeError('Lit renderer expected a callable component.');
				}

				const component = input.component;
				const renderMarkup = async (): Promise<string> => {
					if (input.children === undefined) {
						return renderLitValueToString(await component(input.props));
					}
					const children =
						typeof input.children === 'string'
							? input.children
							: await renderLitValueToString(input.children);
					const content = await component({
						...input.props,
						children: LIT_COMPONENT_CHILDREN_SLOT_MARKER,
					});
					return injectLitRenderedChildren(await renderLitValueToString(content), children);
				};
				const html = await waitForContent(renderMarkup(), input.delivery);

				return {
					html,
					canAttachAttributes: true,
					integrationName: LIT_PLUGIN_NAME,
				};
			},
			wrapContent: wrapLitContent,
			normalizeForeignChildProps: awaitForeignChildren,
		};
	},
);

const STARTS_WITH_ELEMENT = /^\s*<[a-z]/i;

/**
 * @remarks
 * A string that starts with an element is markup, as the JSX of Kita returns in a `.lit.tsx` file, and stays a string, since the JSX
 * around it takes no template of Lit. Any other string stays as it is: text has no element for the trigger, and the
 * token of a Foreign Child works in a template of Lit and in the JSX of Kita, but no wrapper does in both.
 */
function wrapLitContent(content: unknown, { tag, attributes }: ContentWrapper): unknown {
	const written = Object.entries(attributes).map(([name, value]) => ` ${name}="${value}"`);
	const openTag = `${tag}${written.join('')}`;
	if (typeof content === 'string')
		return STARTS_WITH_ELEMENT.test(content) ? `<${openTag}>${content}</${tag}>` : content;
	return staticHtml`<${unsafeStatic(openTag)}>${content}</${unsafeStatic(tag)}>`;
}

export type LitRenderer = InstanceType<typeof LitRenderer>;

/**
 * Creates a {@link LitRenderer} that renders Page routes in the static-export worker once a session exists.
 *
 * @remarks
 * Serving has no session, so page SSR runs in-process. Static export may create the renderer before
 * `staticExport()` assigns the session, so the hook reads it when it runs instead of capturing its
 * construction-time value.
 */
export function createLitRenderer(getRenderSession: () => LitStaticRenderSession | undefined): typeof LitRenderer {
	return class LitStaticExportRenderer extends LitRenderer {
		constructor(options: IntegrationRendererOptions) {
			super({
				...options,
				hooks: { renderRemote: (routeOptions) => renderLitPageInWorker(routeOptions, getRenderSession) },
			});
		}
	};
}

function isFunctionComponent(
	component: EcoComponent,
): component is EcoFunctionComponent<Record<string, unknown>, Promise<EcoPagesElement> | EcoPagesElement> {
	return typeof component === 'function';
}

/**
 * Renders a Lit page route in the static-export worker when a session exists and request data can cross the boundary.
 *
 * @remarks
 * Serving has no session, so this hook declines and core renders in-process. Locals and explicit props also stay
 * in-process during export: locals are request objects, and the worker re-imports the route module.
 */
async function renderLitPageInWorker(
	options: RouteRendererOptions,
	getRenderSession: () => LitStaticRenderSession | undefined,
): Promise<RouteRenderResult | undefined> {
	const renderSession = getRenderSession();

	if (!renderSession || options.locals !== undefined || options.props !== undefined) {
		return undefined;
	}

	const params: PageParams = options.params ?? {};
	const result = await renderSession.renderPageInWorker({
		filePath: options.file,
		params,
		query: options.query,
	});

	const { html, ...metadata } = result;
	return { body: html, ...metadata };
}
