/**
 * This module contains the react plugin for Ecopages
 * @module
 */
import {
	getStylesheetKinds,
	requireAppRuntime,
	type BundleProfile,
	type IntegrationRuntimeContext,
} from '@ecopages/core/integration';
import {
	IntegrationPlugin,
	type AppTypes,
	type EcoBuildPlugin,
	type ServerRequirement,
} from '@ecopages/core/integration/build';
import { findIntegrationForFile } from '@ecopages/core/serve';
import { Logger } from '@ecopages/logger';
import type { CompileOptions } from '@mdx-js/mdx';
import type React from 'react';
import { REACT_PLUGIN_NAME, REACT_SSR_RENDER_TIMEOUT_MAX_MS } from './react.constants.ts';
import type { ReactMdxOptions, ReactPluginOptions } from './react.types.ts';
import { ReactHmrStrategy } from '../hmr/hmr-strategy.ts';
import { ReactDevTransformContributor } from '../dev-transform/react-dev-transform-contributor.ts';
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';
import { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import type { MdxLoaderPlugin } from '@ecopages/mdx/core/loader';
import { createReactMdxLoaderPlugin } from '../mdx/mdx-loader-plugin.ts';
import { BundleService } from '../bundling/bundle.ts';
import type { ReplaceBrowserModule } from '../client-graph/boundary-plugin.ts';
import { appendMdxExtensions, mdxFileTypes, resolveMdxCompilerOptions } from '@ecopages/mdx/core/utils';
import { createServeIntegration, type ReactServeOptions } from '../serve.ts';
import { createServerImportGuardPlugin, refuseDeclaringModule } from '../server/build/import-guard.ts';
import { createServerComponents, type ServerComponents } from '../server/plugin.ts';

export type { ReactMdxOptions, ReactPluginOptions, ReactRendererConfig } from './react.types.ts';
export type { ReactServeOptions } from '../serve.ts';

const appLogger = new Logger('[ReactPlugin]');

/**
 * The name of the React plugin
 */
export const PLUGIN_NAME = REACT_PLUGIN_NAME;

/** What an MDX file compiled for React exports: the body of its `declare module`. */
const REACT_MDX_FILE_TYPE = `import type { ComponentType } from 'react';

const MDXComponent: ComponentType<Record<string, unknown>>;
export default MDXComponent;`;

const resolveReactMdxCompilerOptions = (mdxOptions: ReactMdxOptions): CompileOptions =>
	resolveMdxCompilerOptions(mdxOptions, { jsxImportSource: 'react' });

/**
 * Fails a router adapter written for the generated-entry contract, which a JavaScript config can still pass.
 *
 * @remarks
 * Without `bootstrap` no Page could hydrate, and the first request would fail with an error that names no cause.
 */
function assertValidRouterAdapter(router: ReactRouterAdapter | undefined): void {
	if (router === undefined || typeof router.bootstrap === 'string') return;
	throw new TypeError(
		`reactPlugin({ router }) needs an adapter with a \`bootstrap\`, the package specifier of a module that calls bootPage from '@ecopages/react/page-hydration'. The adapter "${router.name}" has none: \`importPath\`, \`components\` and \`getRouterProps\` were removed.`,
	);
}

/**
 * Fails the removed `explicitGraph` option, which a JavaScript config can still pass, and a router without hydration.
 *
 * @remarks
 * Ignoring `explicitGraph` would leave every Page of an app without a router static, with no error.
 */
function assertValidHydration(options: ReactPluginOptions): void {
	if ('explicitGraph' in options) {
		throw new TypeError(
			'reactPlugin: `explicitGraph` was renamed to `hydratePages`; remove it if you set a `router`.',
		);
	}
	if (options.router !== undefined && options.hydratePages === false) {
		throw new TypeError(
			'reactPlugin: `hydratePages: false` cannot be combined with a `router`, which runs in the script that hydrates the Page. Remove one of the two.',
		);
	}
}

function assertValidRenderTimeout(renderTimeoutMs: number | undefined): void {
	if (
		renderTimeoutMs === undefined ||
		(Number.isInteger(renderTimeoutMs) && renderTimeoutMs > 0 && renderTimeoutMs <= REACT_SSR_RENDER_TIMEOUT_MAX_MS)
	) {
		return;
	}
	throw new RangeError(
		`reactPlugin({ renderTimeoutMs }) must be a whole number of milliseconds from 1 to ${REACT_SSR_RENDER_TIMEOUT_MAX_MS}, got ${renderTimeoutMs}.`,
	);
}

/**
 * Resolves user-facing React plugin options into the serve half's JSON options and the MDX compiler options.
 *
 * Defaults:
 * - `extensions`: `['.tsx']`
 * - `hydratePages`: `true` with a `router`, otherwise `false`
 * - MDX is disabled when `mdx` is omitted
 * - `mdx.extensions`: `['.mdx']`
 */
const resolveReactPluginOptions = (
	options: ReactPluginOptions = {},
): { serve: ReactServeOptions; mdxCompilerOptions?: CompileOptions } => {
	const { extensions: userExtensions, router, mdx, hydratePages, dependencies, renderTimeoutMs } = options;
	assertValidRenderTimeout(renderTimeoutMs);
	assertValidRouterAdapter(router);
	assertValidHydration(options);
	const extensions = [...(userExtensions ?? ['.tsx'])];
	const mdxExtensions = mdx?.extensions ?? ['.mdx'];

	if (mdx !== undefined) {
		appendMdxExtensions(extensions, mdxExtensions);
	}

	return {
		serve: { extensions, mdxExtensions, router, hydratePages, renderTimeoutMs, dependencies },
		mdxCompilerOptions: mdx === undefined ? undefined : resolveReactMdxCompilerOptions(mdx),
	};
};

/**
 * The build half of the React Integration, around the serve half of `@ecopages/react/serve`: the bundle profiles
 * (`react-page` and `react-island`), the MDX loader, the HMR strategy with Fast Refresh and the dev transform
 * contributor. It hands the serve half's renderer the HMR page metadata cache.
 */
export class ReactPlugin extends IntegrationPlugin<React.ReactNode> {
	private readonly routerAdapter: ReactRouterAdapter | undefined;
	private readonly mdxCompilerOptions: CompileOptions | undefined;
	private readonly mdxExtensions: string[];
	private readonly getMdxLoaderPlugin?: () => EcoBuildPlugin;
	private readonly hmrPageMetadataCache: HmrPageMetadataCache;
	private readonly serverComponents: ServerComponents | undefined;
	private bundleService?: BundleService;
	private mdxLoader?: MdxLoaderPlugin;

	constructor(options?: ReactPluginOptions) {
		const { serve, mdxCompilerOptions } = resolveReactPluginOptions(options);
		const hmrPageMetadataCache = new HmrPageMetadataCache();
		const option = options?.experimental?.serverComponents;
		const serverComponents = option
			? createServerComponents(option === true ? {} : option, {
					has: (file) =>
						mdxCompilerOptions !== undefined &&
						serve.mdxExtensions!.some((extension) => file.endsWith(extension)),
					compile: (file) => this.mdxLoader!.compile(file),
				})
			: undefined;

		super({
			serve: serverComponents
				? { module: serverComponents.module, options: serverComponents.serveOptions(serve) }
				: { module: '@ecopages/react/serve', options: serve },
			serveIntegration: serverComponents
				? serverComponents.createServeIntegration(serve, { hmrPageMetadataCache })
				: createServeIntegration(serve, { hmrPageMetadataCache }),
			jsxImportSource: 'react',
		});

		this.serverComponents = serverComponents;
		this.routerAdapter = serve.router;
		this.hmrPageMetadataCache = hmrPageMetadataCache;
		this.mdxCompilerOptions = mdxCompilerOptions;
		this.mdxExtensions = serve.mdxExtensions ?? ['.mdx'];
		this.getMdxLoaderPlugin = mdxCompilerOptions
			? () => {
					if (!this.appConfig?.rootDir) {
						throw new Error('[ReactPlugin] Cannot create MDX loader: appConfig.rootDir is required.');
					}
					const plugin = this.runtime?.build?.buildManifest.server.find(
						(item) => item.name === 'react-mdx-loader',
					);
					if (!plugin) {
						throw new Error('[ReactPlugin] The app build manifest does not contain the React MDX loader.');
					}
					return plugin;
				}
			: undefined;

		if (mdxCompilerOptions) {
			appLogger.debug('MDX mode enabled with React jsx runtime');
		}
	}

	override async setup(context: IntegrationRuntimeContext): Promise<void> {
		this.bundleService = undefined;
		await super.setup(context);
	}

	/**
	 * Maps `react-page` and `react-island` to the plugins a React Page or island module is bundled with.
	 *
	 * @remarks
	 * The plugins are created on the first call for an app runtime, so serving, which never bundles, creates none.
	 */
	override bundleProfiles(profile: BundleProfile): EcoBuildPlugin[] {
		const appConfig = this.appConfig;
		if (!appConfig) {
			throw new Error('[ReactPlugin] Bundle profiles need the app runtime: call setup() first.');
		}
		this.bundleService ??= new BundleService({
			rootDir: appConfig.rootDir,
			appConfig,
			sourceKeys: requireAppRuntime(appConfig).sourceKeys,
			hostIntegrationName: this.name,
			getMdxLoaderPlugin: this.getMdxLoaderPlugin,
			replaceModule: this.replaceModule(appConfig),
		});
		return this.bundleService.createProfilePlugins(profile);
	}

	private replaceModule(appConfig: IntegrationRuntimeContext['appConfig']): ReplaceBrowserModule {
		const { serverComponents } = this;
		if (!serverComponents) return async (_build, file, source) => refuseDeclaringModule(file, source);
		return (...module) => serverComponents.replaceBrowserModule(appConfig, ...module);
	}

	/** Types the imports of MDX files as React components when MDX is enabled. */
	override appTypes(): AppTypes {
		return this.mdxCompilerOptions ? { fileTypes: mdxFileTypes(this.mdxExtensions, REACT_MDX_FILE_TYPE) } : {};
	}

	override listProductionServerModuleEntries(): string[] {
		return this.appConfig ? (this.serverComponents?.serverModules(this.appConfig) ?? []) : [];
	}

	override importQuery(file: string, source: string, query: string): string {
		return this.serverComponents?.importQuery(file, source, query) ?? query;
	}

	override browserBuilt(outputs: readonly string[]): void {
		if (this.appConfig) this.serverComponents?.browserBuilt(this.appConfig, outputs);
	}

	override listServerRequirements(app: IntegrationRuntimeContext['appConfig']): ServerRequirement[] {
		return this.serverComponents?.serverRequirements(app) ?? [];
	}

	/**
	 * Returns the MDX loader when MDX is enabled, and the plugins of server components. Without
	 * those it is one plugin, which keeps `@ecopages/react/server` out of browser code.
	 *
	 * @remarks
	 * The loader is created on the first read for an app runtime and kept, because the renderer and the HMR
	 * strategy reuse the instance the build manifest holds.
	 */
	override plugins(app: IntegrationRuntimeContext['appConfig']): EcoBuildPlugin[] {
		this.mdxLoader = this.mdxCompilerOptions
			? this.resolveMdxLoaderPlugin(this.mdxCompilerOptions, app)
			: undefined;
		return [
			...(this.mdxLoader ? [this.mdxLoader] : []),
			...(this.serverComponents?.plugins(app) ?? [createServerImportGuardPlugin(false)]),
		];
	}

	private resolveMdxLoaderPlugin(
		compilerOptions: CompileOptions,
		appConfig: IntegrationRuntimeContext['appConfig'],
	): MdxLoaderPlugin {
		const requestPipelineMetrics = requireAppRuntime(appConfig).requestPipelineMetrics;
		return createReactMdxLoaderPlugin({
			compilerOptions,
			projectRoot: appConfig.rootDir,
			requestPipelineMetrics,
			stylesheets: getStylesheetKinds(appConfig),
			basePath: appConfig.basePath,
		});
	}

	/**
	 * Provides React-specific HMR strategy with Fast Refresh support.
	 *
	 * The strategy shares a React-only page metadata cache with the renderer so
	 * save-time rebuilds can reuse declared-module analysis without expanding the
	 * core HMR interfaces.
	 *
	 * @returns ReactHmrStrategy instance for handling React component updates
	 */
	override hmr(context: IntegrationRuntimeContext): void {
		super.hmr(context);
		const manager = context.runtime.build?.hmr;
		if (!manager) return;
		const strategy = new ReactHmrStrategy({
			context: manager.getDefaultContext(),
			projectRoot: context.appConfig.rootDir,
			pageMetadataCache: this.hmrPageMetadataCache,
			routerAdapter: this.routerAdapter,
			getMdxLoaderPlugin: this.getMdxLoaderPlugin,
			ownedTemplateExtensions: this.extensions,
			allTemplateExtensions: context.appConfig.templatesExt,
			integrationOf: (filePath) => findIntegrationForFile(context.appConfig.integrations, filePath)?.name,
			replaceModule: this.replaceModule(context.appConfig),
		});
		manager.registerStrategy(strategy);
		manager.registerDevTransformContributor(
			new ReactDevTransformContributor({
				strategy: strategy as ReactHmrStrategy,
				vendorPlugins: () =>
					this.serverComponents?.vendorPlugins(context.appConfig) ?? [createServerImportGuardPlugin(false)],
			}),
		);
	}
}

/**
 * Factory function to create a React plugin instance
 * @param options Configuration options for the React plugin
 * @returns A new ReactPlugin instance
 */
export function reactPlugin(options?: ReactPluginOptions): ReactPlugin {
	return new ReactPlugin(options);
}
