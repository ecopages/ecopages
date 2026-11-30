import { path } from '@ecopages/file-system/path';
import { isEcopagesEnvEnabled } from '../../../env.ts';
import { fileSystem } from '@ecopages/file-system';
import { DEFAULT_ECOPAGES_HOSTNAME, DEFAULT_ECOPAGES_PORT, RESOLVED_ASSETS_DIR } from '../../../constants.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { setupAppRuntimePlugins } from '../../../build/build-adapter.ts';
import { setupAppRuntimeIntegrations } from '../../../build/app-build-manifest-runtime.ts';
import { attachHmrToIntegrations } from './runtime-server-lifecycle.ts';
import { copyDeclaredServerFiles } from '../../../build/copy-server-files.ts';
import { writeProductionAssetLedger } from '../../../build/production-asset-ledger.ts';
import { getPrebuiltHtmlPageModuleScriptUrls } from '../../../html-pages/html-page-module-scripts.ts';
import { writeProductionRouteList } from '../../../build/production-route-list.ts';
import {
	getServerBundleOutputPaths,
	writeServerBundleDeployManifest,
} from '../../../build/server-bundle-deploy-manifest.ts';
import { EMITTED_ECO_CONFIG_FILENAME } from '../../../config/resolve-eco-config-path.ts';
import { CLIENT_OUTPUT_DIR, resolveEntryFile, SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';
import { currentServerGraphDir } from '../../../deployment/server-graph.ts';
import { restoreServerGraphDiscovery } from '../../../build/server-graph-launch.ts';
import type { AppRuntime } from '../../../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { ErrorPageLoaders, StaticRoute } from '../../../types/contracts.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { StaticSiteGenerator } from '../../../static-site-generator/static-site-generator.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import { pageNeedsServer } from '../../../eco/page-data-hooks.ts';
import { copyRuntimePublicDirIfChanged } from './copy-runtime-public-dir.ts';
import { readEndpointHandlers, type EndpointRouteHandlerOptions } from '../http/endpoint-route-handler.ts';
import {
	emitProductionServerModules,
	shouldBuildPagesUnifiedGraph,
} from '../../../build/cache/pages-unified-graph-build.ts';

type StaticBuildDependencies = {
	router: RouteRegistry;
	routeRendererFactory: StaticGenerationRendererResolver;
	staticRoutes?: StaticRoute[];
	errorPageLoaders?: ErrorPageLoaders;
	importServerModule: EndpointRouteHandlerOptions['importServerModule'];
};

export interface StaticBuildOptions {
	baseUrl?: string;
	force?: boolean;
	keepGoing?: boolean;
}

export interface ServeOptions {
	hostname?: string;
	port?: number | string;
}

export interface ServerStaticBuilderParams {
	appConfig: EcoPagesAppConfig;
	runtime: AppRuntime;
	staticSiteGenerator: StaticSiteGenerator;
	serveOptions: ServeOptions;
	/**
	 * Whether the app requires a server entry bundle for production use.
	 * When `true`, the build step bundles the server entry file for `ecopages start`.
	 * Defaults to `false` (static-only build, no server needed).
	 *
	 * @remarks
	 * Covers what the app registers: Explicit Routes and WebSocket handlers. An endpoint file or a Page that needs a
	 * server (Dynamic, revalidating or with middleware) under the pages directory is known only once the Route
	 * Registry has scanned it, so {@link ServerStaticBuilder.build} adds them to this decision.
	 */
	needsServerBundle?: boolean;
	logger?: ServerStaticBuilderLogger;
	entryFile?: string;
}

/**
 * Minimal logger dependency used by the static builder.
 */
export interface ServerStaticBuilderLogger {
	warn(message: string, detail?: string): unknown;
	info(message: string): unknown;
	debug(message: string): unknown;
	error(message: string): unknown;
}

/**
 * Handles static site generation.
 */
export class ServerStaticBuilder {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly runtime: AppRuntime;
	private readonly staticSiteGenerator: StaticSiteGenerator;
	private serveOptions: ServeOptions;
	private readonly needsServerBundle: boolean;
	private readonly logger: ServerStaticBuilderLogger;
	private readonly entryFile: string;
	private exportPrepared = false;
	private serverGraphEmitted = false;

	constructor({
		appConfig,
		runtime,
		staticSiteGenerator,
		serveOptions,
		needsServerBundle,
		logger,
		entryFile,
	}: ServerStaticBuilderParams) {
		this.appConfig = appConfig;
		this.runtime = runtime;
		this.staticSiteGenerator = staticSiteGenerator;
		this.serveOptions = serveOptions;
		this.needsServerBundle = needsServerBundle ?? false;
		this.logger = logger ?? appLogger;
		this.entryFile = resolveEntryFile({ entryFile });
	}

	/** Keeps build-time URLs aligned with the server's actual listening port. */
	setRuntimeBinding(input: { port: number; runtimeOrigin: string }): void {
		this.serveOptions = { ...this.serveOptions, port: input.port };
	}

	/**
	 * Empties the configured output directory, then copies public files into `client/`.
	 *
	 * @remarks
	 * Every build renders from source in a fresh process, so nothing in a previous output is reusable.
	 */
	private prepareExportDirectory(): void {
		const { distDir: outputDir } = getServerBundleOutputPaths(this.appConfig);
		const exportDir = this.appConfig.absolutePaths?.distDir ?? path.join(outputDir, CLIENT_OUTPUT_DIR);
		fileSystem.ensureDir(outputDir, true);
		fileSystem.ensureDir(exportDir);

		this.runtime.runtimeAssetsPrepared = false;

		const srcPublicDir = path.join(
			this.appConfig.rootDir,
			this.appConfig.srcDir ?? 'src',
			this.appConfig.publicDir ?? 'public',
		);
		if (fileSystem.exists(srcPublicDir)) {
			copyRuntimePublicDirIfChanged(srcPublicDir, exportDir);
		}
		fileSystem.ensureDir(path.join(exportDir, RESOLVED_ASSETS_DIR));
	}

	/**
	 * Empties `dist/`, copies the public directory into `dist/client/` and sets the Processors up.
	 *
	 * @remarks
	 * Call it before the router reads any Page, so a Page module that resolves what a Processor generates in
	 * `setup()` finds it. Integrations are activated when production emit imports their modules. The next
	 * {@link build} then skips this work once; a build without a prior call prepares the export itself.
	 */
	async prepareExport(): Promise<void> {
		this.prepareExportDirectory();
		await this.refreshRuntimeAssets();
		this.exportPrepared = true;
	}

	private async refreshRuntimeAssets(): Promise<void> {
		appLogger.debugTime('refreshRuntimeAssets');
		try {
			await setupAppRuntimePlugins({
				appConfig: this.appConfig,
			});

			if (this.runtime.hmr?.isEnabled()) {
				attachHmrToIntegrations(this.appConfig);
			}
		} finally {
			appLogger.debugTimeEnd('refreshRuntimeAssets');
		}
	}

	private get serverEntryPath(): string {
		return path.resolve(this.appConfig.rootDir, this.entryFile);
	}

	/**
	 * Emits the server graph `ecopages start` runs, with the server entry and the config as entries.
	 *
	 * @remarks
	 * A build launched by the CLI runs from a graph prepared before it (`currentServerGraphDir()`), so it emits
	 * nothing. A build run in process from source emits it here, into `dist/server/`: up front in production, so the
	 * Pages and the views the entry imports load from it, and otherwise once the build knows a server is needed.
	 */
	private async emitServerGraph(dependencies: StaticBuildDependencies): Promise<void> {
		await emitProductionServerModules({
			appConfig: this.appConfig,
			router: dependencies.router,
			staticRoutes: dependencies.staticRoutes,
			errorPageLoaders: dependencies.errorPageLoaders,
			serverEntry: fileSystem.exists(this.serverEntryPath)
				? { entryPath: this.serverEntryPath, configPath: this.appConfig.absolutePaths?.config }
				: undefined,
		});
		this.serverGraphEmitted = true;
	}

	/**
	 * Removes the server graph a static-only build emitted in process, so `<distDir>` holds only the client output.
	 *
	 * @remarks
	 * A CLI build leaves this to the CLI, which removes the staged graph it prepared (`publishServerGraph`).
	 */
	private discardServerGraph(): void {
		const { serverOutdir } = getServerBundleOutputPaths(this.appConfig);
		if (fileSystem.exists(serverOutdir)) fileSystem.remove(serverOutdir);
	}

	/**
	 * Makes the server graph visible to `ecopages start` by writing its deploy manifest last.
	 *
	 * @throws When the server entry file does not exist.
	 */
	private writeServerGraphDeployManifest(): void {
		const { serverOutdir } = getServerBundleOutputPaths(this.appConfig);
		if (!fileSystem.exists(path.join(serverOutdir, SERVER_BUNDLE_FILENAME))) {
			throw new Error(
				`Cannot build the server: entry file "${this.entryFile}" not found in "${this.appConfig.rootDir}".`,
			);
		}
		const emittedConfig = path.join(serverOutdir, EMITTED_ECO_CONFIG_FILENAME);
		writeServerBundleDeployManifest(this.appConfig, path.join(serverOutdir, SERVER_BUNDLE_FILENAME), {
			emittedConfigModule: fileSystem.exists(emittedConfig) ? EMITTED_ECO_CONFIG_FILENAME : undefined,
			outputDir: serverOutdir,
		});
		this.logger.info('Server graph ready');
	}

	/**
	 * Records the processed file dependencies beside the server bundle, which is the only consumer of them.
	 *
	 * @remarks
	 * The production prebuild already wrote the app-wide browser build there; this adds what rendering processed.
	 */
	private async writeAssetLedger(buildsServerBundle: boolean): Promise<void> {
		if (buildsServerBundle) {
			writeProductionAssetLedger(this.appConfig, await getPrebuiltHtmlPageModuleScriptUrls(this.appConfig));
		}
	}

	/**
	 * Generates a static build of the site for deployment.
	 * @param dependencies.router - The initialized router
	 * @param dependencies.routeRendererFactory - The route renderer factory
	 * @param dependencies.staticRoutes - Explicit static routes registered via app.static()
	 * @param dependencies.importServerModule - The server-module loader endpoint requests use
	 *
	 * @remarks
	 * Every server entry is emitted into `dist/server/` before endpoints are checked, so a broken
	 * module fails the build with the error its first request would log. `ecopages start` loads those
	 * emitted modules and never compiles. Static generation resolves each Integration's global scripts after the
	 * app-wide browser build, so none is bundled on its own into `dist/`.
	 */
	async build(options: StaticBuildOptions | undefined, dependencies: StaticBuildDependencies): Promise<void> {
		const { baseUrl: explicitBaseUrl, force = false } = options ?? {};

		const baseUrl =
			explicitBaseUrl ??
			`http://${this.serveOptions.hostname || DEFAULT_ECOPAGES_HOSTNAME}:${this.serveOptions.port || DEFAULT_ECOPAGES_PORT}`;

		if (!this.exportPrepared) {
			await this.prepareExport();
		}
		this.exportPrepared = false;

		await this.buildPreparedExport(baseUrl, force, dependencies, options?.keepGoing);
	}

	/**
	 * Whether a Page under the pages directory can only be served by a running server, so the build must emit the
	 * server bundle `ecopages start` runs.
	 *
	 * @remarks
	 * Pages load from their final paths alongside any declared server files. Visit every Page so a load
	 * failure stops the build even after a Page already established that a server is required.
	 */
	private async hasRequestTimePage(dependencies: StaticBuildDependencies): Promise<boolean> {
		const pageRoutes = dependencies.router.templateRoutes.filter((route) => route.role === 'page');
		if (pageRoutes.length === 0) return false;
		await setupAppRuntimeIntegrations({ appConfig: this.appConfig });
		let needsServer = false;
		for (const route of pageRoutes) {
			const renderer = dependencies.routeRendererFactory.getPageRenderer(route.filePath);
			const page = (await renderer.loadPageModule(route.filePath)).default;
			if (pageNeedsServer(page, this.appConfig.cache?.defaultStrategy)) needsServer = true;
		}
		return needsServer;
	}

	private async buildPreparedExport(
		baseUrl: string,
		force: boolean,
		dependencies: StaticBuildDependencies,
		keepGoing: boolean | undefined,
	): Promise<void> {
		const endpointRoutes = dependencies.router.templateRoutes.filter((route) => route.role === 'endpoint');
		const serverGraphDir = currentServerGraphDir();
		const runsFromServerGraph = serverGraphDir !== undefined;
		this.serverGraphEmitted = runsFromServerGraph;
		if (serverGraphDir) restoreServerGraphDiscovery(serverGraphDir, this.appConfig.rootDir);
		if (!runsFromServerGraph && shouldBuildPagesUnifiedGraph()) {
			await this.emitServerGraph(dependencies);
		}
		writeProductionRouteList(this.appConfig, dependencies.router.templateRoutes);
		await copyDeclaredServerFiles(this.appConfig);

		const hasRequestTimePage = await this.hasRequestTimePage(dependencies);
		const buildsServerBundle = this.needsServerBundle || endpointRoutes.length > 0 || hasRequestTimePage;

		for (const route of endpointRoutes) {
			readEndpointHandlers(await dependencies.importServerModule(route.filePath), route);
		}

		if (buildsServerBundle) {
			if (!this.serverGraphEmitted) await this.emitServerGraph(dependencies);
			this.writeServerGraphDeployManifest();
		}

		await this.staticSiteGenerator.run({
			router: dependencies.router,
			baseUrl,
			routeRendererFactory: dependencies.routeRendererFactory,
			staticRoutes: dependencies.staticRoutes,
			errorPageLoaders: dependencies.errorPageLoaders,
			force,
			keepGoing,
		});

		await this.writeAssetLedger(buildsServerBundle);
		if (!buildsServerBundle && !runsFromServerGraph) this.discardServerGraph();

		if (isEcopagesEnvEnabled('ECOPAGES_BENCH') && !isEcopagesEnvEnabled('ECOPAGES_BENCH_VERBOSE')) {
			this.logger.debug('Build completed');
		} else {
			this.logger.info('Build completed');
		}
	}
}
