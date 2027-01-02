import { requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { getStylesheetKinds } from '@ecopages/core/integration';
import { IntegrationPlugin, type AppTypes, type EcoBuildPlugin } from '@ecopages/core/integration/build';
import { mdxFileTypes } from '@ecopages/mdx/core/utils';
import type { JsxRenderable } from '@ecopages/jsx';
import {
	appendMdxExtensions,
	createMdxLoaderPlugin,
	resolveMdxCompilerOptions,
	type ResolvedMdxCompileOptions,
} from './ecopages-jsx-mdx-loader.ts';
import { ejsxHmrOwnershipRecorder } from './ecopages-jsx-hmr-ownership.ts';
import { EcopagesJsxHmrStrategy } from './ecopages-jsx-hmr-strategy.ts';
import { EcopagesJsxDevTransformContributor } from './dev-transform/ecopages-jsx-dev-transform-contributor.ts';
import { invalidateRadiantRegisteredScriptSsrRegistration } from './radiant-registered-script-ssr-invalidation.ts';
import type { EcopagesJsxPluginOptions } from './ecopages-jsx.types.ts';
import { createServeIntegration, type EcopagesJsxServeOptions } from './serve.ts';

export type {
	EcopagesJsxMdxOptions,
	EcopagesJsxPluginOptions,
	EcopagesJsxRendererConfig,
} from './ecopages-jsx.types.ts';
export type { EcopagesJsxServeOptions } from './serve.ts';

/**
 * Resolves user-facing plugin options into the serve half's JSON options and the MDX compiler options.
 *
 * Defaults:
 * - `extensions`: `['.tsx']`
 * - `radiant`: `true`
 * - MDX is disabled when `mdx` is omitted
 * - `mdx.extensions`: `['.mdx']`
 */
const resolvePluginOptions = (
	options: EcopagesJsxPluginOptions = {},
): { serve: EcopagesJsxServeOptions; mdxCompilerOptions?: ResolvedMdxCompileOptions } => {
	const { extensions: userExtensions, radiant, mdx, integrationDependencies } = options;

	const extensions = [...(userExtensions ?? ['.tsx'])];
	const mdxExtensions = mdx?.extensions ?? ['.mdx'];

	if (mdx !== undefined) {
		appendMdxExtensions(extensions, mdxExtensions);
	}

	return {
		serve: { extensions, mdxExtensions, radiant: radiant ?? true, integrationDependencies },
		mdxCompilerOptions: mdx === undefined ? undefined : resolveMdxCompilerOptions(mdx),
	};
};

/**
 * The build half of the Ecopages JSX Integration, around the serve half of `@ecopages/ecopages-jsx/serve`: the MDX
 * loader, the HMR strategy and the dev transform contributor. It hands the serve half's renderer the recorder of HMR
 * ownership.
 */
export class EcopagesJsxPlugin extends IntegrationPlugin<JsxRenderable> {
	private readonly includeRadiant: boolean;
	private readonly mdxCompilerOptions?: ResolvedMdxCompileOptions;
	private readonly mdxExtensions: string[];

	constructor(options?: EcopagesJsxPluginOptions) {
		const { serve, mdxCompilerOptions } = resolvePluginOptions(options);
		super({
			serve: { module: '@ecopages/ecopages-jsx/serve', options: serve },
			serveIntegration: createServeIntegration(serve, { hmrOwnership: ejsxHmrOwnershipRecorder }),
			jsxImportSource: '@ecopages/jsx',
		});
		this.includeRadiant = serve.radiant ?? true;
		this.mdxExtensions = serve.mdxExtensions ?? ['.mdx'];
		this.mdxCompilerOptions = mdxCompilerOptions;
	}

	override contentExtensions(): readonly string[] {
		return this.mdxCompilerOptions ? this.mdxExtensions : [];
	}

	/** Types the imports of MDX files as Components when MDX is enabled. */
	override appTypes(): AppTypes {
		return this.mdxCompilerOptions ? { fileTypes: mdxFileTypes(this.mdxExtensions) } : {};
	}

	/**
	 * Returns the build plugins required by the JSX integration.
	 *
	 * @remarks
	 * Returns a new loader declaration without registering or initializing it. The build manifest owns the
	 * resulting instance for the app runtime.
	 */
	override plugins(app: IntegrationRuntimeContext['appConfig']): EcoBuildPlugin[] {
		if (!this.mdxCompilerOptions) {
			return [];
		}

		return [
			createMdxLoaderPlugin({
				compilerOptions: this.mdxCompilerOptions,
				extensions: this.mdxExtensions,
				projectRoot: app.rootDir,
				requestPipelineMetrics: requireAppRuntime(app).requestPipelineMetrics,
				stylesheets: getStylesheetKinds(app),
				basePath: app.basePath,
			}),
		];
	}

	/** Registers JSX HMR strategy, dev-transform plugins, and Radiant SSR invalidation hooks. */
	override hmr(context: IntegrationRuntimeContext): void {
		super.hmr(context);
		const build = context.runtime.build;
		const manager = build?.hmr;
		if (!build || !manager) return;
		const preloadScopes = context.runtime.customElementSsrPreloadScopes;

		const hmrContext = manager.getDefaultContext();
		const absolutePaths = context.appConfig.absolutePaths;
		const strategy = new EcopagesJsxHmrStrategy({
			getRegisteredEntrypoints: hmrContext.getRegisteredEntrypoints,
			getSrcDir: hmrContext.getSrcDir,
			isPageFile: hmrContext.isPageFile,
			isLayoutFile: hmrContext.isLayoutFile,
			getIncludesDir: () => absolutePaths.includesDir,
			getTemplateExtensions: () => this.extensions,
		});

		manager.registerStrategy(strategy);
		manager.registerDevTransformContributor(
			new EcopagesJsxDevTransformContributor({
				strategy,
				getMdxLoaderPlugin: () =>
					build.buildManifest.server.find((plugin) => plugin.name === 'ecopages-jsx-mdx-loader'),
			}),
		);

		if (!this.includeRadiant) {
			return;
		}

		if (preloadScopes) {
			const { sourceKeys } = context.runtime;
			manager.onScriptEntrypointChanged?.((scriptPath) =>
				invalidateRadiantRegisteredScriptSsrRegistration(
					preloadScopes,
					scriptPath,
					sourceKeys.find(scriptPath),
				),
			);
		}
	}
}

/**
 * Creates the JSX integration plugin with resolved defaults.
 */
export const ecopagesJsxPlugin = (options?: EcopagesJsxPluginOptions): EcopagesJsxPlugin =>
	new EcopagesJsxPlugin(options);
