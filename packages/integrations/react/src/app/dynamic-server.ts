import { type ComponentType, lazy } from 'react';
import type { DynamicImport, DynamicLoaderOptions } from './dynamic.ts';

const NullComponent = () => null;

/** The server's `dynamic`: it loads the component only with `ssr: true`. */
export function dynamic<P extends object>(
	importFn: DynamicImport<P>,
	{ ssr = false }: DynamicLoaderOptions = {},
): ComponentType<P> {
	return ssr ? lazy(importFn) : NullComponent;
}
