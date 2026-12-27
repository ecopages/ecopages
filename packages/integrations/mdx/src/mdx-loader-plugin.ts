import type { StylesheetKinds } from '@ecopages/core/integration';
import type { CompileOptions } from '@mdx-js/mdx';
import type { RequestPipelineMetricsState } from '@ecopages/core/build';
import { createMdxLoaderPlugin as createMdxLoaderPluginCore, type MdxLoaderPlugin } from './core/mdx-loader-plugin.ts';

export type MdxLoaderPluginOptions = {
	compilerOptions?: CompileOptions;
	projectRoot: string;
	requestPipelineMetrics: RequestPipelineMetricsState;
	defaultMdExtensions?: string[];
	extensions?: string[];
	includeSourceMap?: boolean;
	loader?: 'js' | 'jsx';
	stylesheets?: StylesheetKinds;
	basePath?: string;
};

export function createMdxLoaderPlugin(options: MdxLoaderPluginOptions): MdxLoaderPlugin {
	return createMdxLoaderPluginCore({
		name: 'mdx-loader',
		integrationName: 'MDX',
		compilerOptions: options.compilerOptions,
		defaultMdExtensions: options.defaultMdExtensions ?? ['.md'],
		projectRoot: options.projectRoot,
		requestPipelineMetrics: options.requestPipelineMetrics,
		extensions: options.extensions,
		includeSourceMap: options.includeSourceMap,
		loader: options.loader,
		stylesheets: options.stylesheets,
		basePath: options.basePath,
	});
}
