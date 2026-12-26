import { type Server as NodeHttpServer } from 'node:http';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import {
	ensureIntegrationRuntimeReady,
	setupAppRuntimeIntegrations,
	setupAppRuntimePlugins,
} from '../../build/app-build-manifest-runtime.ts';
import { appLogger } from '../../global/app-logger.ts';
import { resolveProductionServerEntry } from '../../build/server-bundle-deploy-manifest.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { TrustProxy } from '../../config/user-config-types.ts';
import type {
	ApiHandler,
	ErrorHandler,
	Middleware,
	StaticRoute,
	ErrorPageLoaders,
	EcopagesWebSocketHandler,
} from '../../types/contracts.ts';
import { attachNodeHttpWebSocketUpgrades } from '../shared/ws/node-http-websocket-upgrades.ts';

import { ServerRequestPipeline, type ServerRequestContext } from '../shared/runtime/server-request-pipeline.ts';
import type { ServerStaticBuilder } from '../shared/runtime/server-static-builder.ts';
import { DEFAULT_ECOPAGES_HOSTNAME, DEFAULT_ECOPAGES_PORT } from '../../constants.ts';
import { disposeDevResources, prepareRuntimePublicDir } from '../shared/runtime/runtime-server-lifecycle.ts';
import { resolveServeRuntimeOrigin } from '../shared/runtime/runtime-app-bootstrap.ts';
import { bindRuntimeServer } from '../shared/runtime/bind-runtime-server.ts';
import { createHostPolicy, type HostPolicy } from '../shared/http/host-policy.ts';
import type { RuntimeHost } from './runtime-host.ts';
import { compileApiRoutes, type ApiRoutes, type ServedRoute } from '../shared/http/api-request-pipeline.ts';
import { assertDistinctIntegrationRoutes, assertIntegrationRoutePath } from '../shared/http/integration-routes.ts';
import { createMountResponse, resolveMount, sitePathnameOf } from '../shared/http/base-path-mount.ts';
import { serveDistFile } from '../shared/http/dist-file-handler.ts';
import { applyResponseHeaders } from '../shared/http/response-headers.ts';
import { announceReportOnlyPolicy } from '../shared/http/report-only-policy.ts';
import type { AnyIntegrationPlugin } from '../../plugins/integration-plugin.ts';
import type { AppRuntime } from '../../config/assembly/app-runtime.ts';
import type { DevSession } from './dev-session.ts';
import type { AppHost } from '../app-host.ts';
import type { CacheStore } from '../../types/cache-types.ts';
import { restoreProductionBrowserBuild } from '../shared/runtime/restore-production-browser-build.ts';
import { assertProductionDistComplete } from '../../build/production-dist-complete.ts';
import { requireProductionServerModules } from '../../build/server/server-modules-manifest.ts';
import { isProductionRuntime } from '../../environment.ts';
import { requireBuildRuntime } from '../../utils/app-runtime.ts';

export type NodeServerInstance = NodeHttpServer;
export type NodeServeAdapterServerOptions = {
	port?: number;
	hostname?: string;
	trustProxy?: TrustProxy;
	hostPolicy?: HostPolicy;
};

export interface NodeServerAdapterParams {
	appConfig: EcoPagesAppConfig;
	runtime: AppRuntime;
	runtimeHost: RuntimeHost;
	serveOptions: NodeServeAdapterServerOptions;
	apiHandlers?: ApiHandler[];
	staticRoutes?: StaticRoute[];
	errorPageLoaders?: ErrorPageLoaders;
	errorHandler?: ErrorHandler;
	websocketHandlers?: Map<string, EcopagesWebSocketHandler<unknown, Record<string, string>>>;
	options?: {
		watch?: boolean;
	};
	/**
	 * When Processors and Integrations set up.
	 *
	 * @remarks
	 * `start` sets Processors up before routes are read, except production `ecopages start` with the unified
	 * graph, which sets no Processor up: their outputs are in `dist/`. It activates Integrations
	 * before a network server handles requests. Request-only `app.fetch()` activates only the Integrations used by
	 * that request. `export` empties `dist/` first and prepares the export runtime; `none` leaves runtime assets
	 * alone for a preview that serves an earlier export.
	 */
	runtimeAssetSetup?: 'start' | 'export' | 'none';
	/**
	 * When true, production `start` refuses to run unless `dist/` is a complete
	 * export. `ecopages start` sets this; in-process `app.fetch()` tests do not.
	 */
	requireCompleteDist?: boolean;
	allowPortFallback?: boolean;
	onDevelopmentRestart?: (changedFile: string) => Promise<void>;
	/** The build and dev capabilities the CLI hands the app; a production start has none and only serves. */
	host?: AppHost;
	cacheStore?: CacheStore;
}

type ServerAdapterPhase = 'idle' | 'starting' | 'ready' | 'stopping' | 'stopped';

/**
 * Node.js HTTP server adapter for the Ecopages runtime.
 *
 * It owns Node's HTTP listener, WebSocket upgrades, and development resources.
 * Request routing and rendering run through one composed `ServerRequestPipeline`.
 *
 * Lifecycle:
 * 1. `initialize()` — prepares runtime assets and route handling.
 * 2. `completeInitialization(server)` — called once the HTTP server is listening.
 *    Conditionally wires HMR, WebSocket upgrades, and the file watcher when
 *    `options.watch` is `true`.
 * 3. `handleRequest(request)` — delegates routing to `ServerRequestPipeline`;
 *    answers an error the client's disconnect caused with 499 instead of 500 and sends every
 *    other escaped error through the shared `app.onError` boundary.
 * 4. `buildStatic()` — generates static pages in-process through the shared
 *    static builder (no runtime server), then optionally starts the preview server.
 */

export class NodeServerAdapter {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly runtime: AppRuntime;
	private readonly options: { watch?: boolean };
	private readonly hostPolicy: HostPolicy;
	/**
	 * The hosts `ecopages preview` answers: the same `allowedHosts` and `baseUrl` as the app server, plus the local
	 * defaults, since a preview is a local look at an export whose `baseUrl` names the production site.
	 */
	private readonly previewHostPolicy: HostPolicy;
	private serveOptions: NodeServeAdapterServerOptions;
	private readonly requestPipeline: ServerRequestPipeline;
	private serverInstance: NodeServerInstance | undefined;
	private phase: ServerAdapterPhase = 'idle';
	private ready: Promise<void> | undefined;
	private apiHandlers: ServedRoute[];
	private readonly apiRoutes: ApiRoutes;
	private staticRoutes: StaticRoute[];
	private errorPageLoaders: ErrorPageLoaders;
	private errorHandler?: ErrorHandler;
	private readonly host: AppHost | undefined;
	private staticBuilder: ServerStaticBuilder | undefined;
	private devSession: DevSession | undefined;
	private readonly runtimeAssetSetup: 'start' | 'export' | 'none';
	private readonly requireCompleteDist: boolean;
	private readonly allowPortFallback: boolean;
	private readonly onDevelopmentRestart?: (changedFile: string) => Promise<void>;
	private readonly runtimeHost: RuntimeHost;
	private previewServer: NodeHttpServer | undefined;
	private previewRefusalLogged = false;
	/** Whether the build preview serves has a server bundle, read from disk once. */
	private previewHasServerBundle: boolean | undefined;
	private previewLifecycleTail: Promise<void> = Promise.resolve();
	private disposal: Promise<void> | undefined;
	/** Network requests wait until startup Integration setup and watch initialization are complete. */
	private requestReadiness: Promise<void>;
	private resolveRequestReadiness: () => void = () => {};
	private rejectRequestReadiness: (error: unknown) => void = () => {};
	/**
	 * @remarks
	 * The map owned by `EcopagesApp`, so WebSocket upgrades see every user-registered pattern.
	 */
	private readonly websocketHandlers: Map<string, EcopagesWebSocketHandler<unknown, Record<string, string>>>;

	constructor(options: NodeServerAdapterParams) {
		this.appConfig = options.appConfig;
		this.runtime = options.runtime;
		this.options = options.options ?? {};
		this.serveOptions = options.serveOptions ?? {};
		this.hostPolicy = createHostPolicy({
			allowedHosts: this.appConfig.allowedHosts,
			baseUrl: this.resolveServedBaseUrl(),
			development: this.options.watch === true,
		});
		this.previewHostPolicy = createHostPolicy({
			allowedHosts: this.appConfig.allowedHosts,
			baseUrl: this.appConfig.baseUrl,
			development: true,
		});
		this.requestReadiness = new Promise<void>((resolve, reject) => {
			this.resolveRequestReadiness = resolve;
			this.rejectRequestReadiness = reject;
		});
		void this.requestReadiness.catch(() => {});
		this.requestPipeline = new ServerRequestPipeline({
			appConfig: this.appConfig,
			runtime: this.runtime,
			watch: this.options.watch,
			cacheStore: options.cacheStore,
			runInRequestBuildScope: this.options.watch
				? (operation) => requireBuildRuntime(this.appConfig).buildQueue.withRequestScope(operation)
				: undefined,
		});
		this.runtimeAssetSetup = options.runtimeAssetSetup ?? 'start';
		this.requireCompleteDist = options.requireCompleteDist === true;
		this.allowPortFallback = options.allowPortFallback !== false;
		this.onDevelopmentRestart = options.onDevelopmentRestart;
		const integrationRoutes = this.appConfig.integrations.flatMap((integration) =>
			this.readIntegrationRoutes(integration),
		);
		assertDistinctIntegrationRoutes(integrationRoutes);
		this.apiHandlers = [...(options.apiHandlers ?? []), ...integrationRoutes];
		this.apiRoutes = compileApiRoutes(this.apiHandlers);
		this.staticRoutes = options.staticRoutes || [];
		this.errorPageLoaders = options.errorPageLoaders ?? {};
		this.errorHandler = options.errorHandler;
		this.runtimeHost = options.runtimeHost;
		this.host = options.host;
		this.websocketHandlers = options.websocketHandlers ?? new Map();
	}

	/**
	 * Reads the routes of an Integration, each with a first middleware that waits until the Integration is set up.
	 *
	 * @remarks
	 * A request-only `app.fetch()` sets up only the Integrations a render uses, and such a route renders nothing.
	 */
	private readIntegrationRoutes({ name, serveIntegration }: AnyIntegrationPlugin): ServedRoute[] {
		const { appConfig, runtime } = this;
		const whenReady: Middleware = async (_context, next) => {
			await ensureIntegrationRuntimeReady({ appConfig, integrationName: name });
			return next();
		};
		return (serveIntegration.routes?.({ appConfig, runtime }) ?? []).map((route) => {
			assertIntegrationRoutePath(name, route);
			return { ...route, integration: name, middleware: [whenReady, ...(route.middleware ?? [])] };
		});
	}

	/**
	 * Prepares the adapter for use.
	 *
	 * Order is intentional:
	 * 1. **Loaders** are registered first so processors and integrations can
	 *    reference loader-provided file types in their own plugins.
	 * 2. **Public dir** is copied into the client output before any request arrives. Serve-only
	 *    preview (`none`) and production start from a complete output leave it untouched.
	 * 3. **Processors** are set up after the public dir is in place so they can
	 *    safely reference output-relative paths. Serve-only preview skips both; production
	 *    start from a complete output sets none up: their outputs are in the server graph and the asset ledger.
	 *    An export (`build`, `preview`) empties the configured output directory first. Integrations
	 *    activate at the runtime boundary that uses them.
	 * 4. **Router** is initialised last because it may depend on files written by
	 *    processors during their `setup()` calls, and in build mode it imports Pages.
	 */
	public initialize(): Promise<void> {
		if (this.phase === 'stopping' || this.phase === 'stopped') {
			return Promise.reject(new Error(`Cannot initialize a server adapter while it is ${this.phase}.`));
		}
		if (this.ready) return this.ready;
		if (this.phase !== 'idle') {
			return Promise.reject(new Error(`Cannot initialize a server adapter while it is ${this.phase}.`));
		}

		this.phase = 'starting';
		this.ready = this.initializeResources()
			.then(() => {
				if (this.phase === 'starting') this.phase = 'ready';
			})
			.catch((error: unknown) => {
				this.ready = undefined;
				if (this.phase === 'starting') this.phase = 'idle';
				throw error;
			});
		return this.ready;
	}

	/**
	 * True for production `ecopages start`, which serves only what `ecopages build` wrote.
	 *
	 * @remarks
	 * Such a start checks that `dist/` is complete, sets no Processor up, restores and seals the asset ledger before any
	 * Integration processes a dependency, and leaves `dist/` untouched: the build already copied the
	 * public directory and processed every asset, and the deploy may hold no sources. Any other start
	 * restores no ledger, so a source edited after the build is never served from stale outputs.
	 */
	private startsFromCompleteDist(): boolean {
		return this.runtimeAssetSetup === 'start' && this.requireCompleteDist && isProductionRuntime();
	}

	private async initializeResources(): Promise<void> {
		const fromCompleteDist = this.startsFromCompleteDist();
		if (this.runtimeAssetSetup === 'start' && !fromCompleteDist) {
			prepareRuntimePublicDir(this.appConfig);
		}
		if (this.runtimeAssetSetup === 'export') {
			await this.requireStaticBuilder().prepareExport();
		} else if (this.runtimeAssetSetup === 'start') {
			if (fromCompleteDist) {
				assertProductionDistComplete(this.appConfig.rootDir, this.appConfig.distDir);
				requireProductionServerModules(this.appConfig);
				await restoreProductionBrowserBuild(this.appConfig, { seal: true });
			} else {
				await setupAppRuntimePlugins({ appConfig: this.appConfig });
			}
		}
		await this.requestPipeline.initializeRouteHandling({
			staticRoutes: this.staticRoutes,
			errorPageLoaders: this.errorPageLoaders,
			apiHandlers: this.apiHandlers,
		});
	}

	/**
	 * The static export of `ecopages build` and `ecopages preview`, from the build host.
	 *
	 * @throws When the app has no build host, as at a production start.
	 */
	private requireStaticBuilder(): ServerStaticBuilder {
		if (this.staticBuilder) return this.staticBuilder;
		const build = this.host?.build;
		if (!build) {
			throw new Error(
				'Building or previewing an app runs through ecopages build or ecopages preview, which hand it the static export. A production start only serves.',
			);
		}
		this.staticBuilder = build.createStaticBuilder({
			appConfig: this.appConfig,
			runtime: this.runtime,
			serveOptions: this.serveOptions,
			serverRoutes: [
				...this.apiHandlers
					.filter(({ integration }) => integration === undefined)
					.map(({ method, path }) => `${method} ${path}`),
				...[...this.websocketHandlers.keys()].map((path) => `WebSocket ${path}`),
			],
		});
		return this.staticBuilder;
	}

	/**
	 * The origin the server answers as: `baseUrl`, or under development with no configured `baseUrl` the origin it
	 * binds, which `EcopagesApp` adopts as `baseUrl` once the server listens.
	 *
	 * @remarks
	 * The host policy is built before the server binds, so it cannot wait for the adopted origin. The bound hostname is
	 * already known here; only the port may still change on fallback, and the policy does not compare ports.
	 */
	private resolveServedBaseUrl(): string {
		if (this.options.watch !== true || !this.appConfig.baseUrlFromDefault) return this.appConfig.baseUrl;
		return resolveServeRuntimeOrigin({ hostname: this.serveOptions.hostname, port: this.serveOptions.port });
	}

	public getServerOptions(): NodeServeAdapterServerOptions & { hostPolicy: HostPolicy } {
		return {
			...this.serveOptions,
			trustProxy: this.appConfig.trustProxy,
			hostPolicy: this.hostPolicy,
		};
	}

	public applyBoundPort(input: { port: number; runtimeOrigin: string }): void {
		this.runtime.origin = input.runtimeOrigin;
		this.serveOptions = { ...this.serveOptions, port: input.port };
	}

	public async listStaticGenerationRoutes(input: { runtimeOrigin: string }) {
		return await this.requestPipeline.listStaticGenerationRoutes(input);
	}

	public async buildStatic(options?: {
		preview?: boolean;
		force?: boolean;
		keepGoing?: boolean;
	}): Promise<string | undefined> {
		await this.initialize();

		const baseUrl = resolveServeRuntimeOrigin(this.serveOptions);
		await this.requireStaticBuilder().build(
			{ baseUrl, force: options?.force, keepGoing: options?.keepGoing, preview: options?.preview },
			{
				...this.requestPipeline.getStaticBuildContext(),
				staticRoutes: this.staticRoutes,
				errorPageLoaders: this.errorPageLoaders,
			},
		);

		if (!options?.preview) {
			return undefined;
		}

		return this.startPreviewServer();
	}

	/**
	 * Serves an existing static export without running SSG. Used by e2e preview
	 * launchers after a shared prewarm build.
	 */
	public async servePreviewOnly(): Promise<string | undefined> {
		await this.initialize();

		const distPath = this.appConfig.absolutePaths.distDir;
		if (!fileSystem.exists(distPath)) {
			throw new Error(
				`Cannot serve preview without building first: client output directory "${path.relative(this.appConfig.rootDir, distPath)}" not found in "${this.appConfig.rootDir}".`,
			);
		}

		return this.startPreviewServer();
	}

	private startPreviewServer(): Promise<string | undefined> {
		return this.runPreviewLifecycle(async () => {
			this.ensurePreviewCanStart();
			await this.stopPreviewServerNow();
			this.ensurePreviewCanStart();

			const binding = await bindRuntimeServer(this.runtimeHost, {
				serveOptions: {
					hostname: String(this.serveOptions.hostname || DEFAULT_ECOPAGES_HOSTNAME),
					port: Number(this.serveOptions.port ?? DEFAULT_ECOPAGES_PORT),
					hostPolicy: this.previewHostPolicy,
					trustProxy: this.appConfig.trustProxy,
					handleRequest: (request) => this.handlePreviewRequest(request),
				},
				allowPortFallback: this.allowPortFallback,
				usePortManager: true,
				prompt: this.host?.promptForPort,
			});
			this.previewServer = binding.server;
			if (this.phase === 'stopping' || this.phase === 'stopped') {
				await this.stopPreviewServerNow();
				this.ensurePreviewCanStart();
			}

			return binding.runtimeOrigin;
		});
	}

	/**
	 * Serves the export under the Base Path, as a static host serving the output folder at that path does.
	 *
	 * @remarks
	 * Preview renders no route, so the mount is resolved here as the request pipeline resolves it: the bare prefix
	 * redirects, a path outside it is a plain 404, and header rules match the Site Path.
	 */
	private async handlePreviewRequest(request: Request): Promise<Response> {
		const mount = resolveMount(new URL(request.url), this.appConfig.basePath);
		if (mount.kind !== 'site') return createMountResponse(mount);
		const response = await serveDistFile(request, mount.pathname, {
			distDir: this.appConfig.absolutePaths.distDir,
			watchMode: false,
			resolveExportedPages: true,
		});
		this.explainPreviewRefusal(request, mount.pathname, response.status);
		return applyResponseHeaders(response, mount.pathname, this.appConfig.headers);
	}

	/**
	 * Says why preview refuses a request the app's server might answer, on the first one: a 405 for a method that is
	 * not a GET or a HEAD, or a 404 for a path one of the app's routes matches.
	 *
	 * @remarks
	 * A static-only build gets no message, since `ecopages start` refuses it.
	 */
	private explainPreviewRefusal(request: Request, sitePathname: string, status: number): void {
		if (this.previewRefusalLogged || (status !== 404 && status !== 405)) return;
		const url = new URL(request.url);
		if (status === 404 && !this.requestPipeline.matchesAppRoute(url, sitePathname, this.apiRoutes)) return;
		const { rootDir, distDir } = this.appConfig;
		this.previewHasServerBundle ??=
			resolveProductionServerEntry(rootDir, path.resolve(rootDir, distDir)) !== undefined;
		if (!this.previewHasServerBundle) return;
		this.previewRefusalLogged = true;
		appLogger.warn(
			`ecopages preview only serves the files of the build, so it answered ${request.method} ${url.pathname} with ${status}. API handlers, server functions and Dynamic Pages need ecopages start.`,
		);
	}

	/**
	 * @remarks Preview changes run in order so overlapping starts cannot orphan listeners, and disposal can prevent a queued or in-flight start.
	 */
	private runPreviewLifecycle<T>(operation: () => Promise<T>): Promise<T> {
		const result = this.previewLifecycleTail.then(operation, operation);
		this.previewLifecycleTail = result.then(
			() => undefined,
			() => undefined,
		);
		return result;
	}

	private stopPreviewServer(): Promise<void> {
		return this.runPreviewLifecycle(() => this.stopPreviewServerNow());
	}

	private async stopPreviewServerNow(): Promise<void> {
		const activeServer = this.previewServer;
		if (!activeServer) return;

		await this.runtimeHost.stop(activeServer);
		if (this.previewServer === activeServer) this.previewServer = undefined;
	}

	private ensurePreviewCanStart(): void {
		if (this.phase === 'stopping' || this.phase === 'stopped') {
			throw new Error('Cannot start a preview after adapter disposal has begun.');
		}
	}

	public dispose(): Promise<void> {
		if (this.disposal) return this.disposal;
		if (this.phase === 'stopped') return Promise.resolve();

		this.phase = 'stopping';
		const ready = this.ready;
		this.disposal = Promise.resolve()
			.then(async () => {
				await ready?.catch(() => {});
				await this.disposeResources();
			})
			.finally(() => {
				this.phase = 'stopped';
			});
		return this.disposal;
	}

	private async disposeResources(): Promise<void> {
		this.rejectRequestReadiness(new Error('Server adapter was disposed before request handling became ready.'));
		await this.disposeRuntimeResources();
	}

	private async disposeRuntimeResources(): Promise<void> {
		const session = this.devSession;
		this.devSession = undefined;
		const errors: unknown[] = [];
		try {
			if (session) {
				await session.dispose();
			} else {
				await disposeDevResources({ appConfig: this.appConfig });
			}
		} catch (error) {
			errors.push(error);
		}
		try {
			await this.stopPreviewServer();
		} catch (error) {
			errors.push(error);
		}
		this.serverInstance = undefined;
		if (errors.length === 1) throw errors[0];
		if (errors.length > 1) throw new AggregateError(errors, 'Failed to release server adapter resources');
	}

	/**
	 * Handles a Web `Request` directly through the shared pipeline and returns a Web `Response`.
	 *
	 * Delegates all routing, caching, and response handler logic to `ServerRequestPipeline`. Escaped
	 * errors go through the shared `app.onError` boundary, which answers client aborts with 499. This
	 * path supports request-only `app.fetch()` use without a bound listener.
	 */
	public async handleRequest(request: Request): Promise<Response> {
		return await this.handleRequestInternal(request, false);
	}

	/**
	 * Handles an HTTP request after watch-mode startup has completed.
	 *
	 * @remarks
	 * The Node transport uses this entry point so the first network request waits for Integration warmup. A request
	 * answered once the dev server graph is restarting gets its 503, however long it waited.
	 */
	public async handleServerRequest(request: Request): Promise<Response> {
		return await this.handleRequestInternal(request, true);
	}

	private async handleRequestInternal(request: Request, waitForReadiness: boolean): Promise<Response> {
		await this.initialize();

		const context: ServerRequestContext = {
			apiRoutes: this.apiRoutes,
			errorHandler: this.errorHandler,
			serverInstance: this.serverInstance,
		};

		const sitePathname = sitePathnameOf(new URL(request.url), this.appConfig.basePath);
		const finish = (response: Response) =>
			announceReportOnlyPolicy(applyResponseHeaders(response, sitePathname, this.appConfig.headers));
		try {
			if (waitForReadiness) {
				await this.requestReadiness;
			}
			const restarting = this.runtime.devServerGraph?.restartResponse();
			if (restarting) return finish(restarting);
			return finish(await this.requestPipeline.handleSharedRequest(request, context));
		} catch (error) {
			return finish(await this.requestPipeline.handleUnexpectedRequestError(error, request, context));
		}
	}

	/**
	 * Called once the HTTP server is bound and listening.
	 *
	 * When `options.watch` is `true` this method wires the full HMR pipeline:
	 * - A `WebSocketServer` is attached to the existing HTTP server via the
	 *   `upgrade` event (no separate port needed).
	 * - `NodeClientBridge` tracks active WebSocket connections and handles
	 *   broadcast + heartbeat cleanup.
	 * - The watch-only `DevSession` owns HMR, watches the filesystem and triggers incremental
	 *   rebuilds, notifying connected clients via the bridge.
	 * - Shared watcher bootstrapping listens for route-level file changes and
	 *   refreshes the router and response handlers when pages are added or removed.
	 *
	 * WebSocket upgrade requests that do not match a known path are rejected with an
	 * immediate socket destroy to prevent unhandled upgrade leaks.
	 */
	public async completeInitialization(server: NodeServerInstance): Promise<void> {
		this.serverInstance = server;

		try {
			if (this.options?.watch) {
				const dev = this.host?.dev;
				if (!dev) throw new Error('Watch mode runs through ecopages dev, which hands the app its dev session.');
				this.devSession = dev.createSession({
					appConfig: this.appConfig,
					runtime: this.runtime,
					server,
					hostPolicy: this.hostPolicy,
					requestPipeline: this.requestPipeline,
					errorHandler: this.errorHandler,
					websocketHandlers: this.websocketHandlers,
					onDevelopmentRestart: this.onDevelopmentRestart,
					configureResponseHandlers: () =>
						this.requestPipeline.configureResponseHandlers({
							staticRoutes: this.staticRoutes,
							errorPageLoaders: this.errorPageLoaders,
						}),
					createWatchRefreshCallback: () =>
						this.requestPipeline.createWatchRefreshCallback({
							staticRoutes: this.staticRoutes,
							errorPageLoaders: this.errorPageLoaders,
							apiHandlers: this.apiHandlers,
						}),
				});
				await this.devSession.start();
			} else {
				if (this.runtimeAssetSetup === 'start') {
					await setupAppRuntimeIntegrations({ appConfig: this.appConfig });
					if (this.startsFromCompleteDist()) {
						requireProductionServerModules(this.appConfig);
						await this.requestPipeline.renderRuntimeBaseUrlFiles();
					}
				}
				attachNodeHttpWebSocketUpgrades(server, {
					runtimeOrigin: this.runtime.origin,
					trustProxy: this.appConfig.trustProxy,
					hostPolicy: this.hostPolicy,
					basePath: this.appConfig.basePath,
					websocketHandlers: this.websocketHandlers,
				});
			}
			this.resolveRequestReadiness();
		} catch (error) {
			this.rejectRequestReadiness(error);
			throw error;
		}

		appLogger.debug('Node server adapter initialization completed', {
			apiHandlers: this.apiHandlers.length,
			staticRoutes: this.staticRoutes.length,
			hasErrorHandler: !!this.errorHandler,
			hmrEnabled: this.devSession !== undefined && this.runtime.build?.hmr?.isEnabled() === true,
		});
	}
}
