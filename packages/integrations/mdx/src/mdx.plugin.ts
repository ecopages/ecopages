import type { EcoPagesElement } from '@ecopages/core';
import { isDevelopmentRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import {
	IntegrationPlugin,
	mergeIntegrationOptions,
	type AppTypes,
	type EcoBuildPlugin,
} from '@ecopages/core/integration/build';
import { Logger } from '@ecopages/logger';
import type { CompileOptions } from '@mdx-js/mdx';
import { createMdxLoaderPlugin } from './mdx-loader-plugin.ts';
import { getStylesheetKinds, requireAppRuntime } from '@ecopages/core/integration';
import { mdxFileTypes } from './core/mdx-file-types.ts';
import { MDX_PLUGIN_NAME } from './mdx.constants.ts';
import { createServeIntegration } from './serve.ts';
import type { MDXPluginConfig } from './mdx.types.ts';
import type { JsxImportSource } from './core/jsx-import-source.ts';

export type { MDXPluginConfig, StandaloneMdxCompilerOptions } from './mdx.types.ts';
export type { MdxServeOptions } from './serve.ts';
export type { JsxImportSource, KnownJsxImportSource, ThirdPartyJsxImportSource } from './core/jsx-import-source.ts';

const appLogger = new Logger('[MDXPlugin]');

/**
 * The name of the MDX plugin
 */
export const PLUGIN_NAME = MDX_PLUGIN_NAME;

const defaultOptions: CompileOptions = {
	format: 'detect',
	outputFormat: 'program',
	jsxRuntime: 'automatic',
	development: isDevelopmentRuntime(),
};

function assertStandaloneJsxImportSource(
	jsxImportSource: string | null | undefined,
): asserts jsxImportSource is JsxImportSource {
	if (!jsxImportSource) {
		throw new Error(
			'Standalone `mdxPlugin()` requires `compilerOptions.jsxImportSource` (for example `@kitajs/html`). React-backed MDX should use `reactPlugin({ mdx: {} })`; Ecopages JSX MDX should use `ecopagesJsxPlugin({ mdx: {} })`; Solid MDX should use `solidPlugin({ mdx: {} })`.',
		);
	}

	if (jsxImportSource === 'react' || jsxImportSource.startsWith('react/')) {
		throw new Error(
			'Standalone `mdxPlugin()` does not support React JSX runtimes. Use `reactPlugin({ mdx: { compilerOptions: ... } })` instead.',
		);
	}

	if (jsxImportSource === '@ecopages/jsx' || jsxImportSource.startsWith('@ecopages/jsx/')) {
		throw new Error(
			'Standalone `mdxPlugin()` does not support the Ecopages JSX runtime. Use `ecopagesJsxPlugin({ mdx: { compilerOptions: ... } })` instead.',
		);
	}

	if (
		jsxImportSource === '@solidjs/web' ||
		jsxImportSource.startsWith('@solidjs/web/') ||
		jsxImportSource === 'solid-js' ||
		jsxImportSource.startsWith('solid-js/')
	) {
		throw new Error(
			'Standalone `mdxPlugin()` does not support Solid JSX runtimes. Use `solidPlugin({ mdx: {} })` instead.',
		);
	}
}

/**
 * Splits configured markdown extensions into the two buckets understood by the
 * MDX loader.
 *
 * `.mdx` remains the native MDX extension list. `.md` is special: it is only
 * treated as MDX when a caller explicitly opts it into the pipeline, so we keep
 * it separate rather than hiding that behavior inside a pair of constructor
 * filters.
 */
function splitMarkdownExtensions(extensions: string[]): Pick<CompileOptions, 'mdExtensions' | 'mdxExtensions'> {
	const mdExtensions: string[] = [];
	const mdxExtensions: string[] = [];

	for (const extension of extensions) {
		if (extension === '.md') {
			mdExtensions.push(extension);
			continue;
		}

		mdxExtensions.push(extension);
	}

	return { mdExtensions, mdxExtensions };
}

/**
 * The build half of the standalone MDX Integration: the MDX compiler, around the serve half of
 * `@ecopages/mdx/serve`.
 *
 * Standalone `mdxPlugin()` is for third-party JSX runtimes. Set
 * `compilerOptions.jsxImportSource` explicitly (for example `@kitajs/html`).
 * React-backed MDX should be configured through
 * `reactPlugin({ mdx: { compilerOptions: ... } })`.
 * Ecopages JSX MDX should use `ecopagesJsxPlugin({ mdx: {} })`.
 */
export class MDXPlugin extends IntegrationPlugin<EcoPagesElement> {
	private readonly compilerOptions: CompileOptions;

	constructor({ compilerOptions, ...options }: MDXPluginConfig) {
		super({
			serve: { module: '@ecopages/mdx/serve', options },
			serveIntegration: createServeIntegration(options),
		});

		const { mdExtensions, mdxExtensions } = splitMarkdownExtensions(this.extensions);

		const finalCompilerOptions = mergeIntegrationOptions(
			{
				...defaultOptions,
				mdxExtensions,
				mdExtensions,
			},
			compilerOptions ?? {},
		);
		const jsxImportSource = finalCompilerOptions.jsxImportSource;

		assertStandaloneJsxImportSource(jsxImportSource);

		this.compilerOptions = finalCompilerOptions;

		appLogger.debug(`MDX plugin configured with jsxImportSource: ${jsxImportSource}`);
	}

	/** Types the imports of MDX files as Components. */
	override appTypes(): AppTypes {
		return { fileTypes: mdxFileTypes(this.extensions) };
	}

	override contentExtensions(): readonly string[] {
		return this.extensions;
	}

	override plugins(app: IntegrationRuntimeContext['appConfig']): EcoBuildPlugin[] {
		return [
			createMdxLoaderPlugin({
				compilerOptions: this.compilerOptions,
				projectRoot: app.rootDir,
				requestPipelineMetrics: requireAppRuntime(app).requestPipelineMetrics,
				stylesheets: getStylesheetKinds(app),
				basePath: app.basePath,
			}),
		];
	}

	/**
	 * Declares the browser entries the integration's compiled modules import.
	 *
	 * @remarks
	 * An MDX compile emits `jsx`/`jsxDEV` calls that import the runtime subpath of its configured
	 * `jsxImportSource` even when the document imports nothing, so the runtime must be in the vendor
	 * graph before the first response. The runtime resolves from the app, which configures it.
	 */
	override hmr(context: IntegrationRuntimeContext): void {
		super.hmr(context);
		const manager = context.runtime.build?.hmr;
		if (!manager) return;
		const jsxImportSource = this.compilerOptions.jsxImportSource;
		manager.registerDevTransformContributor({
			getVendorEntries: () => ({
				resolveFrom: context.appConfig.rootDir,
				specifiers: [`${jsxImportSource}/jsx-runtime`, `${jsxImportSource}/jsx-dev-runtime`],
			}),
		});
	}
}

/**
 * Factory function to create an MDX plugin instance.
 * @param options Configuration options for the MDX plugin
 * @returns A new MDXPlugin instance
 */
export function mdxPlugin(options: MDXPluginConfig): MDXPlugin {
	return new MDXPlugin(options);
}
