import { type ComponentProps, type ComponentType, createElement, type LazyExoticComponent, lazy } from 'react';
import { useIsClient } from './client-only.ts';

export type DynamicImport = () => Promise<{ default: ComponentType<any> }>;

export type DynamicLoaderOptions = {
	/** Whether the server renders the component too. Defaults to `false`. */
	ssr?: boolean;
};

/**
 * Loads a React component on demand. The server renders nothing in its place unless `ssr` is `true`.
 *
 * @remarks
 * The `node` export condition selects the server's version, `dynamic-server.ts`. Without `ssr`, hydration renders
 * nothing first, like the server, and the component loads right after. Put a `<Suspense>` close around it: while the
 * component loads, React shows the fallback of the nearest boundary in place of everything inside it, so one high in
 * the Page hides content the server already rendered.
 */
export function dynamic(
	importFn: DynamicImport,
	{ ssr = false }: DynamicLoaderOptions = {},
): LazyExoticComponent<ComponentType<any>> | ComponentType<any> {
	const LazyComponent = lazy(importFn);
	if (ssr) return LazyComponent;

	return function DynamicComponent(props: ComponentProps<typeof LazyComponent>) {
		return useIsClient() ? createElement(LazyComponent, props) : null;
	};
}
