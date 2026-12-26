/**
 * What a production start loads of the React Integration.
 *
 * @remarks
 * Internal: the build names this module, and an app never imports it. What an app declares its server components with is
 * `@ecopages/react/server`.
 *
 * @module
 */

import { defineServeIntegration, type AssetDefinition, type ServeIntegration } from '@ecopages/core/integration';
import type React from 'react';
import type { ReactRouterAdapter } from './contracts/router-adapter.ts';
import type { HmrPageMetadataCache } from './hmr/page-metadata-cache.ts';
import type { ReactRendererConfig } from './plugin/react.types.ts';
import { REACT_PLUGIN_NAME } from './plugin/react.constants.ts';
import { ReactRenderer } from './render/react-renderer.ts';

export { ReactRenderer } from './render/react-renderer.ts';

/**
 * Options of the React serve half, resolved by the build half. They must be JSON-serializable.
 *
 * @remarks
 * Hydration and islands name the `react-page` and `react-island` bundle profiles as data; the build half maps them
 * to bundler plugins.
 */
export type ReactServeOptions = {
	/** Every extension the Integration renders, MDX extensions included. @default ['.tsx'] */
	extensions?: string[];
	/** The extensions whose Pages are MDX. @default ['.mdx'] */
	mdxExtensions?: string[];
	/** The router adapter, as data: its name, bootstrap specifier and JSON options. */
	router?: ReactRouterAdapter;
	/** Whether the browser hydrates React Pages. @default `true` with a `router`, otherwise `false` */
	hydratePages?: boolean;
	/** How long server rendering waits for Suspense, in milliseconds. */
	renderTimeoutMs?: number;
	dependencies?: AssetDefinition[];
};

/** What the build half hands the serve half. A production start passes none. */
export type ReactBuildHooks = {
	/** Records the Page and island entrypoints React renders, for the React HMR strategy. */
	hmrPageMetadataCache: HmrPageMetadataCache;
};

/**
 * The serve half of the React Integration: `ReactRenderer`, server rendering through `react-dom`, hydration and
 * island assets named by bundle profile, the router adapter as data, and the Page payload.
 */
export function createServeIntegration(
	options: ReactServeOptions = {},
	build?: ReactBuildHooks,
	wrapFlightContent?: ReactRendererConfig['wrapFlightContent'],
): ServeIntegration<React.ReactNode> {
	const reactConfig = {
		routerAdapter: options.router,
		mdxExtensions: options.mdxExtensions ?? ['.mdx'],
		hmrPageMetadataCache: build?.hmrPageMetadataCache,
		hydratePages: options.hydratePages,
		renderTimeoutMs: options.renderTimeoutMs,
		wrapFlightContent,
	};
	return defineServeIntegration<React.ReactNode>({
		name: REACT_PLUGIN_NAME,
		extensions: options.extensions ?? ['.tsx'],
		renderer: (base) => new ReactRenderer({ ...base, reactConfig }),
		bundlesPageDependencies: true,
		acceptsParams: true,
		integrationDependencies: options.dependencies ?? [],
	});
}
