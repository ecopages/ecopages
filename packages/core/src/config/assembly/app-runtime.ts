import { path } from '@ecopages/file-system/path';
import { ProcessedAssetLedger } from '../../assets/asset-processing-service/processed-asset-ledger.ts';
import { ProcessedStylesheetCache } from '../../assets/asset-processing-service/processors/stylesheet/processed-stylesheet-cache.ts';
import { createBuildAdapter } from '../../build/build-adapter.ts';
import { sealAppBuildManifest } from '../../build/app-build-manifest-runtime.ts';
import { BuildInputDependencyIndex, seedProcessorWatchPaths } from '../../build/cache/build-input-dependency-index.ts';
import { createAppBuildManifest } from '../../build/contracts/build-manifest.ts';
import { BuildQueue } from '../../build/runtime/build-queue.ts';
import { createRequestPipelineMetricsState } from '../../diagnostics/request-pipeline-metrics.ts';
import { createHtmlPageWarningState } from '../../html-pages/html-page-warning-state.ts';
import { createHtmlPageModuleScriptState } from '../../html-pages/html-page-module-scripts.ts';
import { SessionPageBrowserGraphCache } from '../../route-renderer/orchestration/page-browser-graph/page-browser-graph-session.ts';
import { AppModuleLoader } from '../../build/server/app-module-loader.service.ts';
import { StaticComponentRenders } from '../../route-renderer/orchestration/static-component-renders.ts';
import type { EcoPagesAppConfig } from '../internal-types.ts';
import type { ServerGraph } from '../../deployment/server-graph.ts';
import type { ServerGraphPackageImport } from '../../build/rolldown/server-graph-plugins.ts';
import type { BuildAdapter } from '../../build/build-adapter.ts';
import type { AppBuildManifest } from '../../build/contracts/build-manifest.ts';
import type { AppModuleLoaderContract } from '../../build/server/app-module-loader.service.ts';
import type { ProductionServerModulesManifest } from '../../build/server/server-modules-manifest.ts';
import type { RequestPipelineMetricsState } from '../../diagnostics/request-pipeline-metrics.ts';
import type { HtmlPageWarningState } from '../../html-pages/html-page-warning-state.ts';
import type { HtmlPageModuleScriptState } from '../../html-pages/html-page-module-scripts.ts';
import type { CustomElementScriptPreloadScopeState } from '../../route-renderer/orchestration/custom-element-scripts/custom-element-script-preload-invalidation.ts';
import type { DevelopmentInvalidationService } from '../../dev/invalidation/development-invalidation.service.ts';
import type { DevelopmentStylesheetService } from '../../dev/stylesheets/development-stylesheet.service.ts';
import type { PageCacheService } from '../../page-cache/page-cache-service.ts';
import type { RouteRegistry } from '../../router/server/route-registry.ts';
import type { IHmrManager } from '../../types/contracts.ts';
import { getRuntimeArgv } from '../../utils/runtime.ts';
import { SourceKeys } from '../../utils/source-key.ts';
import { MISSING_APP_RUNTIME } from '../../utils/app-runtime.ts';
import { isProductionExport, resolveEntryCommand } from '../../utils/parse-cli-args.ts';
import type { DevServerGraph } from '../../build/server/dev-server-graph.ts';

export { requireAppRuntime } from '../../utils/app-runtime.ts';

export type { RegisteredScriptEntrypointChangeHandler } from '../../types/contracts.ts';

/**
 * When an activation resolves each Integration's global scripts (`integrationDependencies`).
 *
 * @remarks
 * - `activation`: right after a successful `setup()`, in dev, `ecopages start` and request-only `app.fetch()`.
 * - `browser-build`: never at activation. A production export (`ecopages build`, `ecopages preview`) and the Lit
 *   static-render worker resolve them through `resolveIntegrationDependencies()` once their app-wide browser build is
 *   known, so no global script is bundled on its own into `dist/client`.
 */
export type GlobalScriptResolution = 'activation' | 'browser-build';

/** Options fixed when the {@link AppRuntime} is created. */
export interface AppRuntimeOptions {
	/**
	 * @defaultValue `'browser-build'` when the process runs `ecopages build` or `ecopages preview` without
	 * `--serve-only`, otherwise `'activation'`.
	 */
	globalScriptResolution?: GlobalScriptResolution;
}

/**
 * Per-app state assembled once for a finalized config.
 *
 * @remarks
 * `origin` starts as `baseUrl` and updates when the runtime binds its listening origin. `hmr` stays
 * `null` until a watch-mode dev session creates an HMR manager, and resets to `null` when dev resources
 * are disposed. `developmentInvalidation` stays `null` until development services need it, then the
 * watcher and HMR manager share that instance. `developmentStylesheets` stays `null` until the watcher or the dev
 * transform server needs it. `pageCache` stays `null` until the server adapter stores one.
 */
export interface AppRuntime {
	buildAdapter: BuildAdapter;
	buildManifest: AppBuildManifest;
	buildQueue: BuildQueue;
	buildInputIndex: BuildInputDependencyIndex;
	productionServerModules: ProductionServerModulesManifest | null;
	pageBrowserGraphSession: SessionPageBrowserGraphCache;
	developmentInvalidation: DevelopmentInvalidationService | null;
	developmentStylesheets: DevelopmentStylesheetService | null;
	moduleLoader: AppModuleLoaderContract;
	pageCache: PageCacheService | null;
	integrationActivations: Map<string, Promise<void>>;
	/**
	 * Fixed for the runtime's lifetime, so the first activation, whichever caller starts it, follows the strategy of
	 * the whole run.
	 */
	readonly globalScriptResolution: GlobalScriptResolution;
	runtimeAssetsPrepared: boolean;
	hmrAttachedToIntegrations: boolean;
	/**
	 * Id shared by every production manifest written during one `ecopages build`.
	 *
	 * @remarks
	 * Null until a production export creates one. `ecopages start` reads the id
	 * from the files in `dist/` instead of this field.
	 */
	productionBuildId: string | null;
	/** The emitted server graph this app runs from, set when the graph's own `createApp` created it. */
	serverGraph?: ServerGraph;
	/** The graph `ecopages dev` runs from, which serves the server modules the app imports. */
	devServerGraph?: DevServerGraph;
	/**
	 * Each import of an installed package the production server graph leaves for the runtime, once per specifier,
	 * emitted id and importing folder, which a standalone build packages (`build/standalone`).
	 */
	serverGraphPackageImports: Map<string, ServerGraphPackageImport>;
	/**
	 * Every module the server graph build emitted as its own file, by its real source path, relative to the graph.
	 *
	 * @remarks
	 * Kept for the build that emitted the graph, so a later build of a view the entry registered by path imports
	 * those files instead of a second copy (`emitMissingServerModules`).
	 */
	serverGraphChunks?: Map<string, string>;
	/**
	 * Whether the export directory is prepared and the Processors are set up, before the build that renders the export
	 * starts.
	 *
	 * @remarks
	 * `ecopages build` prepares both before it emits the server graph into `dist/server/` (`prepareServerGraphEntry`),
	 * so the build the graph's app runs skips them once, instead of emptying the graph and setting the Processors up
	 * twice.
	 */
	exportPrepared?: boolean;
	htmlPageModuleScripts: HtmlPageModuleScriptState;
	htmlPageWarnings: HtmlPageWarningState;
	customElementSsrPreloadScopes: Map<string, CustomElementScriptPreloadScopeState>;
	requestPipelineMetrics: RequestPipelineMetricsState;
	origin: string;
	hmr: IHmrManager | null;
	/**
	 * The Route Registry of the running server, `null` until the server creates it.
	 */
	router: RouteRegistry | null;
	/**
	 * Absolute source paths of the modules a rendered Page references as a Layout.
	 *
	 * @remarks
	 * Filled during route preparation, so it only grows within a session and holds the Layouts that were
	 * rendered. A Layout is whatever a Page passes as `eco.page({ layout })`, never a folder.
	 */
	layoutFiles: Set<string>;
	/** The Integrations each route rendered a Component of as static HTML, outside an Island Host, in development. */
	staticComponentRenders: StaticComponentRenders;
	/**
	 * Processed and bundled dependencies of the production build, by dependency key, shared by every
	 * asset-processing service.
	 *
	 * @remarks
	 * The app-wide browser build records each script it bundles here, and asset processing each dependency it
	 * processes. `ecopages build` writes it to `dist/server/processed-assets.json`; `ecopages start` restores and
	 * seals it, so rendering serves every dependency from `dist/` and never compiles or writes.
	 */
	processedAssets: ProcessedAssetLedger;
	/** The stylesheets the app's Processor produced, shared by every path that processes one. */
	processedStylesheets: ProcessedStylesheetCache;
	/** Keys the app's source files and resolves the keys this process made back to their files. */
	readonly sourceKeys: SourceKeys;
	/**
	 * True while static generation (`ecopages build`) runs. An asset that cannot be processed then
	 * fails the build.
	 */
	staticGenerationActive: boolean;
}

/**
 * Builds the one {@link AppRuntime} for `appConfig` and stores it on the config.
 *
 * @remarks
 * Finalization calls this once. A second call returns that same object. The module loader is
 * created before the runtime is stored: it reads the server-invalidation counter when a generation
 * is requested, not while it is constructed. The runtime keeps its one `buildQueue` for its lifetime,
 * so identical builds share one in-flight result from config setup onwards.
 *
 * @throws When the config was not assembled by finalization.
 */
export function createAppRuntime(appConfig: EcoPagesAppConfig, options: AppRuntimeOptions = {}): AppRuntime {
	if (appConfig.appRuntime) {
		return appConfig.appRuntime;
	}

	if (!appConfig.loaders || !appConfig.processors || !appConfig.integrations) {
		throw new Error(MISSING_APP_RUNTIME);
	}

	const buildAdapter = createBuildAdapter();
	const sourceKeys = new SourceKeys(appConfig.rootDir);
	const buildQueue = new BuildQueue(buildAdapter);
	const buildInputIndex = new BuildInputDependencyIndex();
	seedProcessorWatchPaths(appConfig, buildInputIndex);

	const runtime: AppRuntime = {
		buildAdapter,
		buildManifest: createAppBuildManifest([]),
		buildQueue,
		buildInputIndex,
		productionServerModules: null,
		pageBrowserGraphSession: new SessionPageBrowserGraphCache(buildInputIndex),
		developmentInvalidation: null,
		developmentStylesheets: null,
		moduleLoader: new AppModuleLoader(appConfig),
		pageCache: null,
		integrationActivations: new Map(),
		globalScriptResolution:
			options.globalScriptResolution ??
			(isProductionExport(resolveEntryCommand(getRuntimeArgv())) ? 'browser-build' : 'activation'),
		runtimeAssetsPrepared: false,
		hmrAttachedToIntegrations: false,
		productionBuildId: null,
		htmlPageModuleScripts: createHtmlPageModuleScriptState(),
		htmlPageWarnings: createHtmlPageWarningState(),
		customElementSsrPreloadScopes: new Map(),
		requestPipelineMetrics: createRequestPipelineMetricsState(),
		origin: appConfig.baseUrl,
		hmr: null,
		router: null,
		layoutFiles: new Set(),
		staticComponentRenders: new StaticComponentRenders(),
		processedAssets: new ProcessedAssetLedger(sourceKeys, path.resolve(appConfig.rootDir, appConfig.distDir)),
		processedStylesheets: new ProcessedStylesheetCache(),
		sourceKeys,
		staticGenerationActive: false,
		serverGraphPackageImports: new Map(),
	};
	appConfig.appRuntime = runtime;
	try {
		runtime.buildManifest = sealAppBuildManifest(appConfig);
	} catch (error) {
		appConfig.appRuntime = undefined;
		throw error;
	}
	return runtime;
}
