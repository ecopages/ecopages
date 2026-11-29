import type { EcoBuildPlugin } from '@ecopages/core/integration';

export type ReactHmrBuildTarget = {
	entrypointPath: string;
	outputUrl: string;
};

export type ReactHmrDevTransformPluginOptions = {
	getMdxLoaderPlugin?: () => EcoBuildPlugin;
	getBuildPlugins: () => EcoBuildPlugin[];
};

export function buildReactDevTransformPlugins(
	options: ReactHmrDevTransformPluginOptions,
	shouldEnableMdx: boolean,
): EcoBuildPlugin[] {
	const plugins = options.getBuildPlugins();

	if (shouldEnableMdx && options.getMdxLoaderPlugin) {
		plugins.unshift(options.getMdxLoaderPlugin());
	}

	return plugins;
}
