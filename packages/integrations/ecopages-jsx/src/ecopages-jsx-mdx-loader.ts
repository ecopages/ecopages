import type { PageFormat } from '@ecopages/core';
import type { CompileOptions } from '@mdx-js/mdx';
import type { StylesheetKinds } from '@ecopages/core/integration';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import type { RequestPipelineMetricsState } from '@ecopages/core/build';
import { createMdxLoaderPlugin as createMdxLoaderPluginCore } from '@ecopages/mdx/core/loader';
import {
	appendMdxExtensions,
	resolveMdxCompilerOptions as resolveMdxCompilerOptionsCore,
} from '@ecopages/mdx/core/utils';
import { ECOPAGES_JSX_PLUGIN_NAME } from './ecopages-jsx.constants.ts';
import type { EcopagesJsxMdxOptions } from './ecopages-jsx.types.ts';

export type ResolvedMdxCompileOptions = CompileOptions & { jsxImportSource: '@ecopages/jsx' };

export { appendMdxExtensions };

/**
 * @remarks
 * `elementAttributeNameCase: 'html'` names the attributes of the elements Markdown and rehype plugins produce as HTML
 * does (`class`, `stroke-width`), which is what `@ecopages/jsx` renders; with MDX's React default a `className` was
 * dropped and a `strokeWidth` was written as is.
 */
export const resolveMdxCompilerOptions = (mdxOptions: EcopagesJsxMdxOptions): ResolvedMdxCompileOptions =>
	resolveMdxCompilerOptionsCore(mdxOptions, {
		jsxImportSource: '@ecopages/jsx',
		defaults: {
			format: 'detect',
			outputFormat: 'program',
			elementAttributeNameCase: 'html',
		},
	}) as ResolvedMdxCompileOptions;

export interface CreateEcopagesJsxMdxLoaderPluginOptions {
	compilerOptions: ResolvedMdxCompileOptions;
	extensions: string[];
	projectRoot: string;
	requestPipelineMetrics: RequestPipelineMetricsState;
	stylesheets?: StylesheetKinds;
	basePath?: string;
	pageFormat?: PageFormat;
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
		basePath: options.basePath,
		pageFormat: options.pageFormat,
	});
