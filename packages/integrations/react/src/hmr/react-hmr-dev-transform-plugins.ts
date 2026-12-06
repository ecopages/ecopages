import type { DevTransformFileAccess, EcoBuildPlugin } from '@ecopages/core/integration/build';
import { createReactRefreshPlugin } from './react-refresh.ts';

export type ReactHmrBuildTarget = {
	entrypointPath: string;
	outputUrl: string;
};

export type ReactHmrDevTransformPluginOptions = {
	getMdxLoaderPlugin?: () => EcoBuildPlugin;
	getBuildPlugins: (access?: DevTransformFileAccess) => EcoBuildPlugin[];
};

/**
 * The plugins of the dev compile of the module at `sourcePath`.
 *
 * @remarks
 * An MDX module goes through the MDX loader first. A module compiled with React Refresh gets it after the plugins
 * that rewrite its imports.
 */
export function buildReactDevTransformPlugins(
	options: ReactHmrDevTransformPluginOptions,
	module: { sourcePath: string; refresh: boolean; access?: DevTransformFileAccess },
): EcoBuildPlugin[] {
	const plugins = options.getBuildPlugins(module.access);

	if (module.sourcePath.endsWith('.mdx')) {
		return options.getMdxLoaderPlugin ? [options.getMdxLoaderPlugin(), ...plugins] : plugins;
	}

	return module.refresh ? [...plugins, createReactRefreshPlugin(module.sourcePath)] : plugins;
}
