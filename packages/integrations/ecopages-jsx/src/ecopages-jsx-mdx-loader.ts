import type { CompileOptions } from '@mdx-js/mdx';
import type { EcoBuildPlugin, StylesheetKinds } from '@ecopages/core/integration';
import type { RequestPipelineMetricsState } from '@ecopages/core/build';
import { createMdxLoaderPlugin as createMdxLoaderPluginCore } from '@ecopages/mdx/core/loader';
import {
	appendMdxExtensions,
	createMdxExtensionFilter,
	resolveMdxCompilerOptions as resolveMdxCompilerOptionsCore,
} from '@ecopages/mdx/core/utils';
import { ECOPAGES_JSX_PLUGIN_NAME } from './ecopages-jsx.constants.ts';
import type { EcopagesJsxMdxOptions } from './ecopages-jsx.types.ts';

export type ResolvedMdxCompileOptions = CompileOptions & { jsxImportSource: '@ecopages/jsx' };

export { appendMdxExtensions, createMdxExtensionFilter };

export const resolveMdxCompilerOptions = (mdxOptions: EcopagesJsxMdxOptions): ResolvedMdxCompileOptions =>
	resolveMdxCompilerOptionsCore(mdxOptions, {
		jsxImportSource: '@ecopages/jsx',
		defaults: {
			format: 'detect',
			outputFormat: 'program',
		},
	}) as ResolvedMdxCompileOptions;

export interface CreateEcopagesJsxMdxLoaderPluginOptions {
	compilerOptions: ResolvedMdxCompileOptions;
	extensions: string[];
	projectRoot: string;
	requestPipelineMetrics: RequestPipelineMetricsState;
	stylesheets?: StylesheetKinds;
}

export const createMdxLoaderPlugin = (options: CreateEcopagesJsxMdxLoaderPluginOptions): EcoBuildPlugin =>
	createMdxLoaderPluginCore({
		name: 'ecopages-jsx-mdx-loader',
		integrationName: ECOPAGES_JSX_PLUGIN_NAME,
		compilerOptions: options.compilerOptions,
		extensions: options.extensions,
		includeSourceMap: false,
		loader: 'js',
		projectRoot: options.projectRoot,
		requestPipelineMetrics: options.requestPipelineMetrics,
		stylesheets: options.stylesheets,
	});
