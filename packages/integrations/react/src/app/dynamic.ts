import { type ComponentType, type LazyExoticComponent, lazy } from 'react';

export type DynamicImport = () => Promise<{ default: ComponentType<any> }>;

export type DynamicLoaderOptions = {
	/** Whether the server renders the component too. Defaults to `false`. */
	ssr?: boolean;
};

/**
 * Loads a React component on demand. The server renders nothing in its place unless `ssr` is `true`.
 *
 * @remarks
 * The `node` export condition selects the server's version, `dynamic-server.ts`.
 */
export function dynamic(
	importFn: DynamicImport,
	_options: DynamicLoaderOptions = {},
): LazyExoticComponent<ComponentType<any>> | ComponentType {
	return lazy(importFn);
}
