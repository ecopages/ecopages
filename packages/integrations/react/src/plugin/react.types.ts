import type { EcoComponent } from '@ecopages/core';
import type { AssetDefinition, ContentWrapper } from '@ecopages/core/integration';
import type { ReactNode } from 'react';
import type { MdxCompilerOptionsInput } from '@ecopages/mdx/core/utils';
import type { ClientRouterOptions } from '@ecopages/core/client';
import type { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import type { ServerFunctionsOptions } from '../server/runtime/function-limits.ts';

export type ReactMdxOptions = MdxCompilerOptionsInput;

/**
 * Options for the React plugin.
 */
export type ReactPluginOptions = {
	extensions?: string[];
	dependencies?: AssetDefinition[];
	/**
	 * Whether the browser hydrates every React Page, its Layouts included. A Page that does not hydrate is static HTML,
	 * apart from its Islands.
	 *
	 * @remarks
	 * With `false` React Pages are static, only Islands hydrate, and no Page loads the client router. The router runs in
	 * the script that hydrates the Page, so `false` with `router` on is an error.
	 *
	 * @default true
	 */
	hydratePages?: boolean;
	/**
	 * Whether links between React Pages navigate in the browser and keep the Layouts both Pages share. An object also
	 * sets the router's options. With `false` each link loads a full page.
	 *
	 * @default `true`, or `false` with `hydratePages: false`
	 * @example
	 * ```ts
	 * reactPlugin({ router: { viewTransitions: false } })
	 * ```
	 */
	router?: boolean | ClientRouterOptions;
	/**
	 * MDX configuration for handling .mdx files within the React plugin.
	 * When configured, MDX files are treated as React pages with full router support.
	 * @example
	 * ```ts
	 * reactPlugin({
	 *   mdx: {
	 *     extensions: ['.mdx', '.md'],
	 *     remarkPlugins: [remarkGfm],
	 *     rehypePlugins: [[rehypePrettyCode, { theme: '...' }]],
	 *   }
	 * })
	 * ```
	 */
	mdx?: ReactMdxOptions;
	/** Features whose API may change in a minor version. */
	experimental?: {
		/**
		 * Turns on `serverComponent()` and `serverFunction()` of `@ecopages/react/server`. An object also sets what holds for
		 * every call to a function and every refresh of a component.
		 *
		 * @remarks
		 * It needs `react-server-dom-parcel` at the exact version of `react`, 19.3.1 or later.
		 *
		 * @example
		 * ```ts
		 * reactPlugin({ experimental: { serverComponents: { timeoutMs: 5000 } } })
		 * ```
		 */
		serverComponents?: true | ServerFunctionsOptions;
	};
	/**
	 * How long server rendering waits for Suspense before serving unfinished
	 * boundaries as their fallback.
	 *
	 * @remarks
	 * React's documented prerender abort delay is 10 seconds. One limit covers
	 * every React tree of a Page render. A `React.lazy()` import or suspending
	 * promise that never settles then leaves that boundary in its fallback for
	 * the browser to retry; the rest of the Page is served. A tree still waiting
	 * outside every boundary fails the render. Must be a whole number from 1 to
	 * 2147483647, the longest Node timer delay.
	 *
	 * @default 10000
	 */
	renderTimeoutMs?: number;
};

export type ReactRendererConfig = {
	/** The options of the client router, which is off without them. */
	router?: ClientRouterOptions;
	mdxExtensions?: string[];
	hmrPageMetadataCache?: HmrPageMetadataCache;
	/** The public `hydratePages` plugin option. @default true */
	hydratePages?: boolean;
	/**
	 * How long server rendering waits for Suspense, in milliseconds.
	 *
	 * @remarks
	 * Mapped from the public `renderTimeoutMs` plugin option. Unfinished
	 * boundaries are served as their fallback when the limit fires.
	 */
	renderTimeoutMs?: number;
	/** What the server components option adds to a render. */
	serverComponents?: ServerComponentRenderHooks;
};

export type ServerComponentRenderHooks = {
	/** Puts the lazy trigger on content that React Flight renders, or returns `undefined` for any other content. */
	wrapFlightContent(content: ReactNode, wrapper: ContentWrapper): ReactNode | undefined;
	/** Throws for a Component of another Integration that a server component renders. */
	refuseForeignComponent(input: { component: EcoComponent; targetIntegration?: string }): void;
};
