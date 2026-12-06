import { writeStandaloneServer } from '../../../build/standalone/write-standalone-server.ts';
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
import { getPrebuiltHtmlPageModuleScriptUrls } from '../../../html-pages/html-page-module-script-state.ts';
import { writeProductionRouteList } from '../../../build/production-route-list.ts';
import {
	getServerBundleOutputPaths,
	writeServerBundleDeployManifest,
} from '../../../build/server-bundle-deploy-manifest.ts';
import { EMITTED_ECO_CONFIG_FILENAME } from '../../../config/resolve-eco-config-path.ts';
import { CLIENT_OUTPUT_DIR, resolveEntryFile, SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';
import type { AppRuntime } from '../../../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { ErrorPageLoaders, StaticRoute } from '../../../types/contracts.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import { StaticSiteGenerator } from '../../../static-site-generator/static-site-generator.ts';
import type { AppHost } from '../../app-host.ts';
import { createClackDefaultPrompt } from './port-manager-default-prompt.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import { pageNeedsServer } from '../../../eco/page-data-hooks.ts';
import { copyRuntimePublicDirIfChanged } from './copy-runtime-public-dir.ts';
import { readEndpointHandlers, type EndpointRouteHandlerOptions } from '../http/endpoint-route-handler.ts';
import {
	emitMissingServerModules,
	emitProductionServerModules,
	shouldBuildPagesUnifiedGraph,
} from '../../../build/cache/pages-unified-graph-build.ts';
import { collectServerModuleEntries } from '../../../build/cache/server-module-entries.ts';
import { markServerGraphStarted } from '../../../deployment/server-graph.ts';

/**
 * Empties the configured output directory, then copies public files into `client/`.
 *
 * @remarks
 * Every build renders from source in a fresh process, so nothing in a previous output is reusable. The server graph
 * the app runs from (`AppRuntime.serverGraph`) stays: an app the CLI built its graph for in `<distDir>/server` runs
 * from it while it builds.
 *
 * @throws When a file of the output is locked: on Windows, an `ecopages start` of the previous build holds the
 * native addons it loaded from `<distDir>/server/node_modules` open, so the error names the file and says to stop it.
 */
export function prepareExportDirectory(appConfig: EcoPagesAppConfig): void {
	const { distDir: outputDir } = getServerBundleOutputPaths(appConfig);
	const exportDir = appConfig.absolutePaths?.distDir ?? path.join(outputDir, CLIENT_OUTPUT_DIR);
	emptyOutputDirectory(outputDir, appConfig.appRuntime?.serverGraph?.dir);
	fileSystem.ensureDir(exportDir);

	const srcPublicDir = path.join(appConfig.rootDir, appConfig.srcDir ?? 'src', appConfig.publicDir ?? 'public');
	if (fileSystem.exists(srcPublicDir)) {
		copyRuntimePublicDirIfChanged(srcPublicDir, exportDir);
	}
	fileSystem.ensureDir(path.join(exportDir, RESOLVED_ASSETS_DIR));
}

/** Empties `outputDir`, or creates it, but for the server graph the app runs from, `runningGraph`. */
function emptyOutputDirectory(outputDir: string, runningGraph: string | undefined): void {
	try {
		if (runningGraph && fileSystem.exists(outputDir)) {
			for (const entry of fileSystem.readdir(outputDir)) {
				const entryPath = path.join(outputDir, entry.name);
				if (path.resolve(entryPath) !== path.resolve(runningGraph)) fileSystem.remove(entryPath);
			}
		} else {
			fileSystem.ensureDir(outputDir, true);
		}
	} catch (error) {
		const { code, path: locked } = error as NodeJS.ErrnoException;
		if (code !== 'EPERM' && code !== 'EBUSY') throw error;
		throw new Error(
			`Cannot empty ${outputDir}: ${locked ?? 'a file in it'} is in use or read-only. On Windows, a running ecopages start of this build holds its native addons open: stop the server, then build again.`,
			{ cause: error },
		);
	}
}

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
	/**
	 * Whether this process serves the build once it is done, as `ecopages preview` does. The server graph then keeps
	 * importing packages from where they are installed, since a copy in its `node_modules` would be a second core in
	 * this process (`writeStandaloneServer`).
	 */
	preview?: boolean;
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

/** The host of `ecopages build` and `ecopages preview`, and of a source-mode `createApp()`: the static export and the port prompt of a preview. */
export function createBuildHost(): AppHost {
	return {
		build: {
			createStaticBuilder: (params) =>
				new ServerStaticBuilder({
					...params,
					staticSiteGenerator: new StaticSiteGenerator({ appConfig: params.appConfig }),
				}),
		},
		promptForPort: createClackDefaultPrompt(),
	};
}

/**
 * Handles static site generation.
 */
export class ServerStaticBuilder {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly runtime: AppRuntime;
	private readonly staticSiteGenerator: StaticSiteGenerator;
	private readonly serveOptions: ServeOptions;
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

	/**
	 * Empties `dist/`, copies the public directory into `dist/client/` and sets the Processors up.
	 *
	 * @remarks
	 * Call it before the router reads any Page, so a Page module that resolves what a Processor generates in
	 * `setup()` finds it. Integrations are activated when production emit imports their modules. The next
	 * {@link build} then skips this work once; a build without a prior call prepares the export itself. An app the
	 * `ecopages` CLI built its server graph for was prepared before the graph (`AppRuntime.exportPrepared`), with the
	 * graph in `dist/server/`, so it is not prepared twice.
	 */
	async prepareExport(): Promise<void> {
		if (this.runtime.exportPrepared) {
			this.runtime.exportPrepared = false;
			this.exportPrepared = true;
			return;
		}
		prepareExportDirectory(this.appConfig);
		this.runtime.runtimeAssetsPrepared = false;
		await this.refreshRuntimeAssets();
		this.exportPrepared = true;
	}

	private async refreshRuntimeAssets(): Promise<void> {
		appLogger.debugTime('refreshRuntimeAssets');
		try {
			await setupAppRuntimePlugins({
				appConfig: this.appConfig,
			});

			if (this.runtime.build?.hmr?.isEnabled()) {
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
	 * A build launched by the CLI runs from a graph prepared before it (`AppRuntime.serverGraph`), so it emits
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
	 * An app that runs from a graph leaves it: the entry may still import from it after `app.start()` returns, so the
	 * CLI removes it when the process exits (`releaseServerGraph`).
	 */
	private discardServerGraph(): void {
		const { serverOutdir } = getServerBundleOutputPaths(this.appConfig);
		if (fileSystem.exists(serverOutdir)) fileSystem.remove(serverOutdir);
	}

	/**
	 * Makes the server graph visible to `ecopages start` by writing its deploy manifest, after every other file of the
	 * build, so a build that failed or was killed is never taken for a finished one. Before it, a build that is not
	 * served from this process copies the packages the graph imports beside it (`writeStandaloneServer`).
	 *
	 * @throws When the server entry file does not exist.
	 */
	private async writeServerGraphDeployManifest(preview: boolean): Promise<void> {
		const { serverOutdir } = getServerBundleOutputPaths(this.appConfig);
		if (!fileSystem.exists(path.join(serverOutdir, SERVER_BUNDLE_FILENAME))) {
			throw new Error(
				`Cannot build the server: entry file "${this.entryFile}" not found in "${this.appConfig.rootDir}".`,
			);
		}
		const emittedConfig = path.join(serverOutdir, EMITTED_ECO_CONFIG_FILENAME);
		const standalone = preview ? undefined : await writeStandaloneServer(this.appConfig, serverOutdir);
		writeServerBundleDeployManifest(this.appConfig, path.join(serverOutdir, SERVER_BUNDLE_FILENAME), {
			emittedConfigModule: fileSystem.exists(emittedConfig) ? EMITTED_ECO_CONFIG_FILENAME : undefined,
			outputDir: serverOutdir,
			standalone,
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
		if (this.runtime.serverGraph) markServerGraphStarted(this.runtime.serverGraph.dir);

		const baseUrl =
			explicitBaseUrl ??
			`http://${this.serveOptions.hostname || DEFAULT_ECOPAGES_HOSTNAME}:${this.serveOptions.port || DEFAULT_ECOPAGES_PORT}`;

		if (!this.exportPrepared) {
			await this.prepareExport();
		}
		this.exportPrepared = false;

		await this.buildPreparedExport(baseUrl, force, dependencies, options?.keepGoing, options?.preview === true);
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
		preview: boolean,
	): Promise<void> {
		const endpointRoutes = dependencies.router.templateRoutes.filter((route) => route.role === 'endpoint');
		const runsFromServerGraph = this.runtime.serverGraph !== undefined;
		this.serverGraphEmitted = runsFromServerGraph;
		if (!runsFromServerGraph && shouldBuildPagesUnifiedGraph()) {
			await this.emitServerGraph(dependencies);
		}
		writeProductionRouteList(this.appConfig, dependencies.router.templateRoutes);
		if (runsFromServerGraph) {
			await emitMissingServerModules(
				this.appConfig,
				collectServerModuleEntries({
					appConfig: this.appConfig,
					router: dependencies.router,
					staticRoutes: dependencies.staticRoutes,
					errorPageLoaders: dependencies.errorPageLoaders,
				}),
				this.serverEntryPath,
			);
		} else {
			await copyDeclaredServerFiles(this.appConfig);
		}

		const hasRequestTimePage = await this.hasRequestTimePage(dependencies);
		const buildsServerBundle = this.needsServerBundle || endpointRoutes.length > 0 || hasRequestTimePage;

		for (const route of endpointRoutes) {
			readEndpointHandlers(await dependencies.importServerModule(route.filePath), route);
		}

		if (buildsServerBundle && !this.serverGraphEmitted) await this.emitServerGraph(dependencies);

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
		if (buildsServerBundle) await this.writeServerGraphDeployManifest(preview);
		else if (!runsFromServerGraph) this.discardServerGraph();

		if (isEcopagesEnvEnabled('ECOPAGES_BENCH') && !isEcopagesEnvEnabled('ECOPAGES_BENCH_VERBOSE')) {
			this.logger.debug('Build completed');
		} else {
			this.logger.info('Build completed');
		}
	}
}
