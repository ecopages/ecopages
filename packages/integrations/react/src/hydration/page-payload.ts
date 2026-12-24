import { createEcoPageDataManifest, serializePageDataScript } from './serialize-page-data-script.ts';
import type { HtmlTemplateProps } from '@ecopages/core';
import type { IntegrationRendererRenderOptions, ProcessedAsset } from '@ecopages/core/integration';
import type { ReactNode } from 'react';

type RenderOptions = IntegrationRendererRenderOptions<ReactNode>;

type PagePropsOptions = {
	pageProps?: HtmlTemplateProps['pageProps'];
	params?: RenderOptions['params'];
	query?: RenderOptions['query'];
};

type PageDataOptions = PagePropsOptions & {
	/** The browser URL of the Page module. */
	moduleUrl: string;
	/** The props each layout tier renders with, outer to inner, as the server resolved them. */
	layoutTiers?: readonly Record<string, unknown>[];
	/** The JSON options of the router adapter, which its bootstrap reads from the page data. */
	routerOptions?: unknown;
};

/**
 * Builds the page data a hydrating React Page ships to the browser.
 *
 * @remarks
 * Keeps hydration payload shaping away from the renderer so orchestration stays
 * focused on component composition instead of document serialization rules.
 */
export class PagePayloadService {
	/**
	 * Resolves the browser-importable page module URL from the processed Page module asset.
	 *
	 * @remarks
	 * The Page module is an entry of the browser build, so its URL is the output the build recorded, or the
	 * development transform URL: it is read from the Page Package, never guessed.
	 */
	resolvePageModuleUrl(pagePackage: RenderOptions['pagePackage']): string | undefined {
		return pagePackage?.assets.find(
			(asset): asset is ProcessedAsset & { srcUrl: string } =>
				asset.kind === 'script' && asset.packageRole === 'page-module' && typeof asset.srcUrl === 'string',
		)?.srcUrl;
	}

	/** The props the Page renders with: what its `props` hook returned, its Params and its Query. */
	buildPageProps({ pageProps, params, query }: PagePropsOptions): Record<string, unknown> {
		return { ...pageProps, params, query };
	}

	/**
	 * Creates the `__ECO_PAGE_DATA__` script of a hydrating Page.
	 *
	 * @remarks
	 * Carries the props of the Page, the layout tier props and the router options. Request `locals` never reach it: a
	 * Page that needs a value from them returns it from `props`.
	 */
	buildPageDataScript(options: PageDataOptions): string {
		return serializePageDataScript(
			createEcoPageDataManifest({
				moduleUrl: options.moduleUrl,
				props: this.buildPageProps(options),
				tiers: options.layoutTiers,
				router: options.routerOptions,
			}),
		);
	}
}
