/**
 * Router adapter interface for React integration.
 * Allows pluggable SPA routers to be used with the React plugin.
 * @module
 */

/**
 * Configuration for a React router adapter.
 * Implement this interface to create custom router integrations.
 *
 * @remarks
 * A router is one static bootstrap module that calls `bootPage` from `@ecopages/react/page-hydration` with its own
 * `createTree`, plus the data it needs, which the adapter writes into the page data as JSON. No code is generated.
 *
 * @example
 * ```ts
 * // my-router/src/page-bootstrap.ts
 * import { createElement } from 'react';
 * import { hydrateRoot } from 'react-dom/client';
 * import { bootPage } from '@ecopages/react/page-hydration';
 * import { MyRouter, PageOutlet } from './router.ts';
 *
 * bootPage({
 *   runtime: { hydrateRoot, createElement },
 *   hasRouter: true,
 *   createTree: (Page, props, tiers, data) =>
 *     createElement(MyRouter, { page: Page, pageProps: props, options: data.router, tierProps: tiers }, createElement(PageOutlet)),
 * });
 *
 * // my-router/src/adapter.ts
 * export const myRouter = (options?: MyRouterOptions): ReactRouterAdapter => ({
 *   name: 'my-router',
 *   bootstrap: '@my/router/page-bootstrap',
 *   options,
 * });
 * ```
 */
export interface ReactRouterAdapter {
	/**
	 * Unique identifier for caching and debugging.
	 */
	name: string;

	/**
	 * Package specifier of the router's page bootstrap module, which replaces `@ecopages/react/page-bootstrap`.
	 *
	 * @remarks
	 * It is linked as a package script, so production builds it into the app-wide browser build and development
	 * serves it from the vendor graph, sharing React with the Pages.
	 *
	 * @example '@ecopages/react-router/page-bootstrap'
	 */
	bootstrap: string;

	/**
	 * JSON-serializable options for the bootstrap.
	 *
	 * @remarks
	 * They are written into `__ECO_PAGE_DATA__` as `router`, and the bootstrap's `createTree` receives them as
	 * `data.router`.
	 */
	options?: unknown;
}
