import {
	serializePageDataManifestScript,
	serializePageDataScript,
	type EcoPageDataProps,
} from './serialize-page-data-script.ts';
import type { EcoComponentConfig, HtmlTemplateProps } from '@ecopages/core';
import type { IntegrationRendererRenderOptions } from '@ecopages/core/integration';
import type { ProcessedAsset } from '@ecopages/core/integration';
import type { HtmlDocumentContribution } from '@ecopages/core/integration';
import type { ReactNode } from 'react';
import { isReactManagedComponent } from '../render/component-ownership.ts';
import { ECO_PAGE_DATA_ROUTER_KEY, ECO_PAGE_DATA_TIERS_KEY } from './page-data-manifest.ts';

type PagePayloadOptions = {
	pageProps?: HtmlTemplateProps['pageProps'];
	params: IntegrationRendererRenderOptions<ReactNode>['params'];
	query: IntegrationRendererRenderOptions<ReactNode>['query'];
	/** The props each layout tier renders with, outer to inner, as the server resolved them. */
	layoutTiers?: readonly Record<string, unknown>[];
	/** The JSON options of the router adapter, which its bootstrap reads from the page data. */
	routerOptions?: unknown;
};

type PagePackage = IntegrationRendererRenderOptions<ReactNode>['pagePackage'];

/**
 * Builds the serialized page payload React exposes to document shells and the browser.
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
	resolvePageModuleUrl(pagePackage: PagePackage | undefined): string | undefined {
		return pagePackage?.assets.find(
			(asset): asset is ProcessedAsset & { srcUrl: string } =>
				asset.kind === 'script' && asset.packageRole === 'page-module' && typeof asset.srcUrl === 'string',
		)?.srcUrl;
	}

	/**
	 * Creates the `__ECO_PAGE_DATA__` script of a hydrating Page.
	 *
	 * @remarks
	 * Without a `moduleUrl` the Page does not hydrate and the script carries flat props that no bootstrap reads.
	 */
	buildPageDataScript(pageProps: HtmlTemplateProps['pageProps'] | undefined, moduleUrl?: string): string {
		const props = { ...((pageProps ?? {}) as EcoPageDataProps) };
		if (moduleUrl) {
			return serializePageDataManifestScript({ moduleUrl, props });
		}
		return serializePageDataScript(props);
	}

	/**
	 * Builds shared document html contributions for router-backed React pages rendered
	 * through a non-React HTML shell.
	 */
	buildNonReactDocumentContributions(options: {
		htmlTemplate: { config?: EcoComponentConfig } | null | undefined;
		pageProps: Record<string, unknown>;
		pageModuleUrl?: string;
		reactIntegrationName: string;
		routerEnabled: boolean;
	}): HtmlDocumentContribution[] | undefined {
		if (isReactManagedComponent(options.htmlTemplate, options.reactIntegrationName) || !options.routerEnabled) {
			return undefined;
		}

		return [
			{
				placement: 'head-append',
				html: this.buildPageDataScript(options.pageProps, options.pageModuleUrl),
			},
		];
	}

	/**
	 * Builds the browser-safe page-props object embedded into the final HTML.
	 *
	 * @remarks
	 * Carries what the Page's `props` hook returned, its Params and Query, the layout tier props and the router options. Request
	 * `locals` never reach it: a Page that needs a value from them returns it from `props`. Page module identity is
	 * threaded via `HtmlTemplateProps.pageModuleUrl`, not serialized page props.
	 */
	buildSerializedPageProps(options: PagePayloadOptions): HtmlTemplateProps['pageProps'] {
		return {
			...options.pageProps,
			params: options.params,
			query: options.query,
			...(options.layoutTiers && { [ECO_PAGE_DATA_TIERS_KEY]: options.layoutTiers }),
			...(options.routerOptions !== undefined && { [ECO_PAGE_DATA_ROUTER_KEY]: options.routerOptions }),
		};
	}
}
