import { type ComponentType, type LazyExoticComponent, lazy } from 'react';
import type { DynamicImport, DynamicLoaderOptions } from './dynamic.ts';

const NullComponent: ComponentType = () => null;

/** The server's `dynamic`: it loads the component only with `ssr: true`. */
export function dynamic(
	importFn: DynamicImport,
	{ ssr = false }: DynamicLoaderOptions = {},
): LazyExoticComponent<ComponentType<any>> | ComponentType<any> {
	return ssr ? lazy(importFn) : NullComponent;
}
