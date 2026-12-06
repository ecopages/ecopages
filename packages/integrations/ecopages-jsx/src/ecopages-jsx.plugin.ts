import {
	IntegrationPlugin,
	type IntegrationRendererBase,
	type IntegrationRuntimeContext,
	type EcoBuildPlugin,
	type IntegrationPluginConfig,
	type ServerDomInstaller,
	type SsrScriptPreload,
} from '@ecopages/core/integration';
import { type AssetDefinition, AssetFactory } from '@ecopages/core/integration';
import { getStylesheetKinds, requireAppRuntime } from '@ecopages/core/integration';
import type { JsxRenderable } from '@ecopages/jsx';
import { ECOPAGES_JSX_PLUGIN_NAME } from './ecopages-jsx.constants.ts';
import { RADIANT_INSTALL_HYDRATOR_FILEPATH } from './resolve-radiant-install-hydrator.ts';
import {
	appendMdxExtensions,
	createMdxLoaderPlugin,
	resolveMdxCompilerOptions,
	type ResolvedMdxCompileOptions,
} from './ecopages-jsx-mdx-loader.ts';
import {
	createEcopagesJsxRenderer,
	createEcopagesJsxRendererHookFactory,
	EcopagesJsxRenderer,
} from './ecopages-jsx-renderer.ts';
import { EcopagesJsxHmrStrategy } from './ecopages-jsx-hmr-strategy.ts';
import { EcopagesJsxDevTransformContributor } from './dev-transform/ecopages-jsx-dev-transform-contributor.ts';
import { invalidateRadiantRegisteredScriptSsrRegistration } from './radiant-registered-script-ssr-invalidation.ts';
import { installRadiantServerDom } from './ecopages-jsx-radiant-light-dom.ts';
import type { EcopagesJsxPluginOptions } from './ecopages-jsx.types.ts';

export type {
	EcopagesJsxMdxOptions,
	EcopagesJsxPluginOptions,
	EcopagesJsxRendererConfig,
} from './ecopages-jsx.types.ts';

const RADIANT_HYDRATOR_SCRIPT_ID = 'ecopages-jsx-radiant-hydrator';

type ResolvedJsxPluginConfig = Omit<IntegrationPluginConfig, 'name' | 'extensions' | 'jsxImportSource'> & {
	extensions: string[];
	includeRadiant: boolean;
	mdxExtensions: string[];
	mdxCompilerOptions?: ResolvedMdxCompileOptions;
};

/**
 * Resolves user-facing plugin options into a fully-defaulted internal config.
 *
 * Defaults:
 * - `extensions`: `['.tsx']`
 * - `radiant`: `true`
 * - MDX is disabled when `mdx` is omitted
 * - `mdx.extensions`: `['.mdx']`
 */
const resolvePluginOptions = (options?: EcopagesJsxPluginOptions): ResolvedJsxPluginConfig => {
	const { extensions: userExtensions, radiant, mdx, ...baseConfig } = options ?? {};

	const extensions = [...(userExtensions ?? ['.tsx'])];
	const mdxExtensions = mdx?.extensions ?? ['.mdx'];
	const mdxEnabled = mdx !== undefined;

	if (mdxEnabled) {
		appendMdxExtensions(extensions, mdxExtensions);
	}

	return {
		...baseConfig,
		extensions,
		includeRadiant: radiant ?? true,
		mdxExtensions,
		mdxCompilerOptions: mdxEnabled && mdx ? resolveMdxCompilerOptions(mdx) : undefined,
	};
};

/** JSX integration plugin for Ecopages, supporting `.tsx` templates and optional Radiant web components. */
export class EcopagesJsxPlugin extends IntegrationPlugin<JsxRenderable> {
	renderer = EcopagesJsxRenderer;
	override readonly bundlesPageDependencies = true;
	override readonly serverDom: ServerDomInstaller | undefined;
	/** Radiant SSR preloads the `ssr: true` scripts of Ecopages JSX Components; without Radiant there is no preloader. */
	override readonly ssrScriptPreload: SsrScriptPreload | undefined;

	private includeRadiant: boolean;
	private mdxCompilerOptions?: ResolvedMdxCompileOptions;
	private mdxExtensions: string[];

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
			}),
		];
	}

	/** Creates the renderer instance with the resolved JSX integration runtime options. */
	override createRenderer(base: IntegrationRendererBase): EcopagesJsxRenderer {
		const jsxConfig = {
			mdxExtensions: this.mdxExtensions,
			radiantSsrEnabled: this.includeRadiant,
		};
		const customRendererOptions = { ...base, jsxConfig };
		const renderer =
			this.renderer === EcopagesJsxRenderer
				? new (createEcopagesJsxRenderer(jsxConfig))(base)
				: new this.renderer({
						...customRendererOptions,
						hooks: createEcopagesJsxRendererHookFactory(jsxConfig),
					});

		renderer.name ||= this.name;
		return renderer;
	}

	constructor(options?: EcopagesJsxPluginOptions) {
		const config = resolvePluginOptions(options);
		const { extensions, includeRadiant, mdxExtensions, mdxCompilerOptions, ...baseConfig } = config;

		super({
			name: ECOPAGES_JSX_PLUGIN_NAME,
			extensions,
			jsxImportSource: '@ecopages/jsx',
			...baseConfig,
		});

		this.includeRadiant = includeRadiant;
		this.ssrScriptPreload = includeRadiant ? 'own' : undefined;
		this.mdxExtensions = mdxExtensions;
		this.mdxCompilerOptions = mdxCompilerOptions;
		this.serverDom = includeRadiant
			? {
					kind: 'complete' as const,
					install: installRadiantServerDom,
				}
			: undefined;

		if (this.includeRadiant) {
			this.integrationDependencies.unshift(...this.getDependencies());
		}
	}

	private getDependencies(): AssetDefinition[] {
		return [
			AssetFactory.createNodeModuleScript({
				position: 'head',
				importPath: RADIANT_INSTALL_HYDRATOR_FILEPATH,
				bundle: true,
				attributes: {
					type: 'module',
					'data-eco-script-id': RADIANT_HYDRATOR_SCRIPT_ID,
				},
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
