import { path } from '@ecopages/file-system/path';
import type { AppRuntime } from '../../../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { RouteRendererFactory } from '../../../route-renderer/route-renderer.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { StaticGenerationRoute } from '../../../router/server/route-registry.ts';
import { startupTrace } from '../../../diagnostics/startup-trace.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { MemoryCacheStore } from '../../../page-cache/memory-cache-store.ts';
import { PageCacheService } from '../../../page-cache/page-cache-service.ts';
import { ExplicitStaticRouteMatcher } from '../http/explicit-static-route-matcher.ts';
import { pageNeedsServer } from '../../../eco/page-data-hooks.ts';
import { FileSystemServerResponseFactory } from '../http/fs-server-response-factory.ts';
import { FileSystemResponseMatcher } from '../http/fs-server-response-matcher.ts';
import { ServerRouteHandler } from './server-route-handler.ts';
import { createRenderContext } from './render-context.ts';
import { ApiRequestPipeline, type ApiRoutes, type ServedRoute } from '../http/api-request-pipeline.ts';
import {
	EndpointRouteHandler,
	findExplicitRoutesOnEndpoints,
	type EndpointRequestContext,
	type EndpointRouteHandlerOptions,
} from '../http/endpoint-route-handler.ts';
import { findAppRoutesOnIntegrationRoutes } from '../http/integration-routes.ts';
import { findRoutesWithoutWildcardMiddleware } from '../http/lost-guards.ts';
import { GeneratedFileRouteHandler } from '../http/generated-file-route-handler.ts';
import { renderRuntimeBaseUrlFiles } from './runtime-base-url-files.ts';
import { appLogger } from '../../../global/app-logger.ts';
import type { ParsedSegmentPath } from '../../../router/server/segment-path-matcher.ts';
import { createRequestPath, type RequestPath } from '../../../router/server/request-path.ts';
import { createMountResponse, resolveMount } from '../http/base-path-mount.ts';
import { joinBasePath } from '../../../utils/base-path.ts';
import { isHtmlResponse, withUncachedDevHtml } from '../http/dev-html.ts';
import { isFileResponse } from '../http/dist-file-handler.ts';
import type { EcoPageComponent, EcoPageFile } from '../../../types/contracts.ts';
import {
	ensureIntegrationRuntimeReady,
	setupAppRuntimeIntegrations,
} from '../../../build/app-build-manifest-runtime.ts';
import type { RouteRegistryPageModuleAdapter } from '../../../router/server/route-registry.ts';
import type { CacheStore } from '../../../types/cache-types.ts';
import type {
	CacheInvalidator,
	ErrorHandler,
	RenderContext,
	StaticRoute,
	ErrorPageLoaders,
} from '../../../types/contracts.ts';

type SharedResponseHandlerDependencies = {
	cacheService: PageCacheService | null;
	fileSystemResponseMatcher: FileSystemResponseMatcher;
	explicitStaticRouteMatcher?: ExplicitStaticRouteMatcher;
};

export type ServerRequestContext<TServer = unknown> = {
	apiRoutes: ApiRoutes;
	errorHandler?: ErrorHandler<Request, TServer>;
	serverInstance?: TServer;
};

/** Runs one request or prewarm. */
export type RequestBuildScope = <T>(operation: () => Promise<T>) => Promise<T>;

export type ServerRequestPipelineOptions = {
	appConfig: EcoPagesAppConfig;
	runtime: AppRuntime;
	watch?: boolean;
	/** The page cache's store; without one, a memory store of `cache.maxEntries` entries. */
	cacheStore?: CacheStore;
	/** When omitted, there is no build-queue scope and no build-input recording. */
	runInRequestBuildScope?: RequestBuildScope;
};

export class ServerRequestPipeline {
	protected readonly appConfig: EcoPagesAppConfig;
	protected readonly runtime: AppRuntime;
	private readonly watchMode: boolean;
	private readonly cacheStore: CacheStore | undefined;
	private readonly runInRequestBuildScope: RequestBuildScope;
	protected router!: RouteRegistry;
	private routerScans = 0;
	protected fileSystemResponseMatcher!: FileSystemResponseMatcher;
	protected routeRendererFactory!: RouteRendererFactory;
	protected routeHandler!: ServerRouteHandler;
	private explicitStaticRouteMatcher: ExplicitStaticRouteMatcher | undefined;
	protected readonly apiRequestPipeline: ApiRequestPipeline<Request, unknown>;
	private sharedPageCacheService: PageCacheService | null | undefined;
	/**
	 * The one loader of endpoint and Generated File modules, shared by requests and the build. Production imports the
	 * emitted module.
	 */
	private readonly importRouteModule: EndpointRouteHandlerOptions['importServerModule'] = (filePath) =>
		this.importServerModule<Record<string, unknown>>(filePath);
	private readonly endpointRouteHandler: EndpointRouteHandler;
	private readonly generatedFileRouteHandler: GeneratedFileRouteHandler;
	/** The build files a production start serves from memory ({@link renderRuntimeBaseUrlFiles}). */
	private readonly runtimeBaseUrlFiles = new Map<string, Buffer>();
	/** Warnings already logged, so a dev route refresh repeats none of them. */
	private readonly loggedRouteWarnings = new Set<string>();

	public constructor(options: ServerRequestPipelineOptions) {
		this.appConfig = options.appConfig;
		this.runtime = options.runtime;
		this.apiRequestPipeline = new ApiRequestPipeline({
			getRenderContext: () => this.getRenderContext(),
			getCacheService: () => this.getCacheService(),
			getMaxRequestBodySize: () => this.appConfig.maxRequestBodySize,
			csrf: this.appConfig.csrf,
		});
		this.endpointRouteHandler = new EndpointRouteHandler({
			apiRequestPipeline: this.apiRequestPipeline,
			importServerModule: this.importRouteModule,
		});
		this.generatedFileRouteHandler = new GeneratedFileRouteHandler({
			importServerModule: this.importRouteModule,
			staticOutputDir: this.appConfig.absolutePaths?.distDir,
			appConfig: this.appConfig,
			notFound: (request, requestPath) => this.routeHandler.renderNotFound(request, requestPath),
			memoryFiles: this.runtimeBaseUrlFiles,
		});
		this.watchMode = options.watch ?? false;
		this.cacheStore = options.cacheStore;
		this.runInRequestBuildScope = options.runInRequestBuildScope ?? ((operation) => operation());
	}

	/**
	 * Renders one declared path inside the request build scope for a DevSession prewarm.
	 *
	 * @remarks
	 * A path that names a Page in another spelling, such as `/docs` for the Page `/docs/`, is rendered at the Page's
	 * own path ({@link ServerRouteHandler.resolvePagePath}), which a request for it would be redirected to.
	 *
	 * @param requestContext - The `app.onError` handler and server, so a prewarmed endpoint's errors
	 * resolve as they would for a request
	 */
	public async renderDevPrewarmPath(
		pathname: string,
		runtimeOrigin: string,
		requestContext: EndpointRequestContext,
	): Promise<void> {
		await this.runInRequestBuildScope(async () => {
			const sitePath = this.routeHandler.resolvePagePath(createRequestPath(pathname)) ?? pathname;
			const response = await this.routeHandler.handleResponse(
				new Request(new URL(joinBasePath(this.appConfig.basePath, sitePath), runtimeOrigin).toString(), {
					method: 'GET',
				}),
				requestContext,
				createRequestPath(sitePath),
			);
			await response.arrayBuffer();
		});
	}

	/**
	 * Renders the build files that embed the build's `baseUrl` again for the app's `baseUrl`, once, for a production
	 * start from a complete `dist/` ({@link renderRuntimeBaseUrlFiles}).
	 */
	public async renderRuntimeBaseUrlFiles(): Promise<void> {
		const files = await renderRuntimeBaseUrlFiles({
			appConfig: this.appConfig,
			router: this.router,
			generatedFiles: this.generatedFileRouteHandler,
		});
		this.runtimeBaseUrlFiles.clear();
		for (const [file, bytes] of files) this.runtimeBaseUrlFiles.set(file, bytes);
	}

	public async initializeRouteHandling(options: {
		staticRoutes: StaticRoute[];
		errorPageLoaders?: ErrorPageLoaders;
		apiHandlers: readonly ServedRoute[];
	}): Promise<void> {
		this.ensureRouteRendererFactory();
		await this.initSharedRouter();
		this.warnSharedRoutes(options.apiHandlers);
		this.configureResponseHandlers(options);
	}

	private warnSharedRoutes(apiHandlers: readonly ServedRoute[]): void {
		const appRoutes = apiHandlers.filter(({ integration }) => integration === undefined);
		const warnings = [
			...findAppRoutesOnIntegrationRoutes(apiHandlers),
			...findRoutesWithoutWildcardMiddleware(appRoutes),
			...findExplicitRoutesOnEndpoints(apiHandlers, this.router.templateRoutes),
		];
		for (const warning of warnings) {
			if (!this.loggedRouteWarnings.has(warning)) {
				this.loggedRouteWarnings.add(warning);
				appLogger.warn(warning);
			}
		}
	}

	private ensureRouteRendererFactory(): void {
		if (this.routeRendererFactory) {
			return;
		}

		this.routeRendererFactory = new RouteRendererFactory({
			appConfig: this.appConfig,
		});
	}

	public createWatchRefreshCallback(options: {
		staticRoutes: StaticRoute[];
		errorPageLoaders?: ErrorPageLoaders;
		apiHandlers: readonly ServedRoute[];
		onRoutesReady?: () => Promise<void> | void;
		onError?: (error: Error) => Promise<void> | void;
	}): () => Promise<void> {
		return async () => {
			try {
				await this.initializeRouteHandling({
					staticRoutes: options.staticRoutes,
					errorPageLoaders: options.errorPageLoaders,
					apiHandlers: options.apiHandlers,
				});

				if (options.onRoutesReady) {
					await options.onRoutesReady();
				}
			} catch (error) {
				if (options.onError) {
					await options.onError(error instanceof Error ? error : new Error(String(error)));
					return;
				}

				throw error;
			}
		};
	}

	/**
	 * Scans the filesystem and dynamically constructs the Route Registry.
	 *
	 * It analyzes the configured pages
	 * directory, building a map of all available UI routes and API endpoints.
	 * The resulting `RouteRegistry` instance becomes the central nervous system for mapping WinterCG incoming
	 * Web Requests (`Request`) to their corresponding internal execution paths.
	 *
	 * @remarks
	 * The registry replaces the current one only once its scan is done. A dev route refresh runs while the pipeline
	 * serves, and {@link configureResponseHandlers} can run during the scan, as the development session's startup does
	 * when a watcher batch refreshes the routes; publishing the registry before its scan would bind the route handler
	 * to an empty registry, and an existing route would answer 404 until the refresh finished. When refreshes overlap,
	 * only the most recently started one publishes, so an older scan that finishes last cannot replace a newer registry.
	 */
	protected async initSharedRouter(): Promise<void> {
		startupTrace.markPhaseStart('route-registry');
		const scan = ++this.routerScans;

		const router = new RouteRegistry({
			pagesDir: path.join(this.appConfig.rootDir, this.appConfig.srcDir, this.appConfig.pagesDir),
			appConfig: this.appConfig,
			origin: this.runtime.origin,
			templatesExt: this.appConfig.templatesExt,
			buildMode: !this.watchMode,
			pageModuleAdapter: this.createRouteRegistryPageModuleAdapter(),
		});

		await router.init();
		if (scan === this.routerScans) {
			this.router = router;
			this.runtime.router = router;
		}
		startupTrace.markPhaseEnd('route-registry');
	}

	private createRouteRegistryPageModuleAdapter(): RouteRegistryPageModuleAdapter {
		this.ensureRouteRendererFactory();

		return {
			loadPageModule: async (filePath) => {
				const module = (await this.routeRendererFactory
					.getPageRenderer(filePath)
					.loadPageModule(filePath)) as EcoPageFile;

				const page = module.default;
				const pageComponent = page as EcoPageComponent<any> | undefined;

				return {
					paths: pageComponent?.paths,
					cache: pageComponent?.cache,
				};
			},
		};
	}

	/**
	 * Sets up the unified rendering pipeline and response matching chain.
	 *
	 * It bridges several sub-systems together so that when an incoming request is received, the adapter knows:
	 * 1. How to render React/Lit pages via `RouteRendererFactory`
	 * 2. How to match logical routes to physical filesystem artifacts via `FileSystemResponseMatcher`
	 * 3. Whether to serve the response from the embedded `PageCacheService` or generate it fresh on the fly.
	 */
	public configureResponseHandlers(options: {
		staticRoutes: StaticRoute[];
		errorPageLoaders?: ErrorPageLoaders;
	}): void {
		this.ensureRouteRendererFactory();

		const { fileSystemResponseMatcher, explicitStaticRouteMatcher } = this.createSharedResponseHandlerDependencies(
			options.staticRoutes,
			options.errorPageLoaders,
		);

		this.fileSystemResponseMatcher = fileSystemResponseMatcher;
		this.explicitStaticRouteMatcher = explicitStaticRouteMatcher;
		this.routeHandler = new ServerRouteHandler({
			router: this.router,
			fileSystemResponseMatcher: this.fileSystemResponseMatcher,
			endpointRouteHandler: this.endpointRouteHandler,
			generatedFileRouteHandler: this.generatedFileRouteHandler,
			explicitStaticRouteMatcher,
		});
	}

	/**
	 * Whether a production start would answer a `GET` of `sitePathname` from the running server: with an app handler,
	 * an endpoint file, or a Page or `app.static()` view that renders at request time.
	 *
	 * @remarks
	 * Preview asks this to explain a 404, so a path or a module that fails to load counts as not.
	 */
	public async answersAtRequestTime(url: URL, sitePathname: string, apiRoutes: ApiRoutes): Promise<boolean> {
		const needsServer = (page: unknown) => pageNeedsServer(page, this.appConfig.cache?.defaultStrategy);
		try {
			const requestPath = createRequestPath(sitePathname);
			if (this.apiRequestPipeline.match(new Request(url), apiRoutes, requestPath.segments)) return true;

			const view = this.explicitStaticRouteMatcher?.match(requestPath.segments);
			if (view) return needsServer((await view.route.loader()).default);

			const route = this.router.matchPath(requestPath, url.searchParams)?.templateRoute;
			if (route?.role === 'endpoint') return true;
			if (route?.role !== 'page') return false;
			await setupAppRuntimeIntegrations({ appConfig: this.appConfig });
			const renderer = this.routeRendererFactory.getPageRenderer(route.filePath);
			return needsServer((await renderer.loadPageModule(route.filePath)).default);
		} catch (error) {
			appLogger.debug(`Could not tell how ${sitePathname} is answered at request time`, error as Error);
			return false;
		}
	}

	private createSharedResponseHandlerDependencies(
		staticRoutes: StaticRoute[],
		errorPageLoaders?: ErrorPageLoaders,
	): SharedResponseHandlerDependencies {
		const fileSystemResponseFactory = new FileSystemServerResponseFactory();

		const cacheService = this.getOrCreateSharedPageCacheService();
		const fileSystemResponseMatcher = new FileSystemResponseMatcher({
			appConfig: this.appConfig,
			assetPrefix: this.appConfig.absolutePaths.distDir,
			router: this.router,
			routeRendererFactory: this.routeRendererFactory,
			errorPageLoaders,
			readGeneratedFile: (pathname) => this.generatedFileRouteHandler.readFile(pathname),
			fileSystemResponseFactory,
			watchMode: this.watchMode,
			memoryFiles: this.runtimeBaseUrlFiles,
			cacheService,
			defaultCacheStrategy: this.appConfig.cache?.defaultStrategy ?? 'static',
		});

		return {
			cacheService,
			fileSystemResponseMatcher,
			explicitStaticRouteMatcher:
				staticRoutes.length > 0
					? new ExplicitStaticRouteMatcher({
							appConfig: this.appConfig,
							routeRendererFactory: this.routeRendererFactory,
							staticRoutes,
						})
					: undefined,
		};
	}

	private createSharedPageCacheServiceFromConfig(): PageCacheService | null {
		const cacheConfig = this.appConfig.cache;
		const watch = this.watchMode;
		const isCacheEnabled = cacheConfig?.enabled ?? !watch;

		if (!isCacheEnabled) {
			return null;
		}

		return new PageCacheService({
			store: this.cacheStore ?? new MemoryCacheStore({ maxEntries: cacheConfig?.maxEntries }),
			enabled: true,
			dependencyIndex: requireAppRuntime(this.appConfig).build?.buildInputIndex,
		});
	}

	private getOrCreateSharedPageCacheService(): PageCacheService | null {
		if (this.sharedPageCacheService !== undefined) {
			return this.sharedPageCacheService;
		}

		const service = this.createSharedPageCacheServiceFromConfig();
		this.sharedPageCacheService = service;
		this.runtime.pageCache = service;
		return service;
	}

	protected getCacheService(): CacheInvalidator | null {
		return this.fileSystemResponseMatcher?.getCacheService() ?? null;
	}

	protected getRenderContext(): RenderContext {
		return createRenderContext({
			integrations: this.appConfig.integrations,
			sourceKeys: requireAppRuntime(this.appConfig).sourceKeys,
			ensureIntegrationReady: (integrationName) =>
				ensureIntegrationRuntimeReady({ appConfig: this.appConfig, integrationName }),
			importServerModule: (viewPath) => {
				const runtime = requireAppRuntime(this.appConfig);
				return runtime.moduleLoader.importSourceModule(runtime.sourceKeys.toKey(viewPath));
			},
		});
	}

	private async importServerModule<T = unknown>(filePath: string): Promise<T> {
		return await requireAppRuntime(this.appConfig).moduleLoader.importModule<T>(filePath);
	}

	private async tryHandleSharedDevClientRequest(request: Request): Promise<Response | null> {
		return (await this.runtime.build?.hmr?.tryHandleDevClientRequest(request)) ?? null;
	}

	/**
	 * Makes an HTML response a dev document through the dev session's HMR manager, while HMR is on.
	 *
	 * @param change - The newest change of the source when the request came in.
	 */
	private async injectSharedHmrHtmlResponse(request: Request, response: Response, change: number): Promise<Response> {
		const hmrManager = this.runtime.build?.hmr;
		if (!isHtmlResponse(response) || isFileResponse(response) || !hmrManager?.isEnabled()) {
			return response;
		}
		return await hmrManager.serveDevDocument(request, response, change);
	}

	private async tryHandleSharedApiRequest(
		request: Request,
		context: ServerRequestContext,
		pathSegments: ParsedSegmentPath,
	): Promise<Response | null> {
		return await this.apiRequestPipeline.tryHandle(
			request,
			context.apiRoutes,
			context.serverInstance,
			context.errorHandler,
			pathSegments,
		);
	}

	/**
	 * Resolves an error that escaped {@link handleSharedRequest} with the same
	 * precedence as API handler errors, so `app.onError` sees it on every runtime.
	 */
	public async handleUnexpectedRequestError(
		error: unknown,
		request: Request,
		context: ServerRequestContext,
	): Promise<Response> {
		const response = await this.apiRequestPipeline.handleError(error, {
			request,
			serverInstance: context.serverInstance,
			errorHandler: context.errorHandler,
		});
		return this.watchMode && isHtmlResponse(response) ? withUncachedDevHtml(response) : response;
	}

	public getStaticBuildContext(): {
		router: RouteRegistry;
		routeRendererFactory: RouteRendererFactory;
		importServerModule: EndpointRouteHandlerOptions['importServerModule'];
		writeGeneratedFiles: (runtimeOrigin: string) => Promise<void>;
	} {
		return {
			router: this.router,
			routeRendererFactory: this.routeRendererFactory,
			importServerModule: this.importRouteModule,
			writeGeneratedFiles: (runtimeOrigin) =>
				this.generatedFileRouteHandler.writeFiles(this.router, runtimeOrigin),
		};
	}

	public async listStaticGenerationRoutes(input: {
		runtimeOrigin: string;
	}): Promise<readonly StaticGenerationRoute[]> {
		return await this.router.listStaticGenerationRoutes(input);
	}

	/**
	 * Processes an incoming WinterCG Web standard Request from the Node adapter.
	 *
	 * 1. Resolves static Hot Module Replacement runtime blobs if development. They stay at the origin root, outside
	 *    the Base Path, since the dev server owns the origin.
	 * 2. Resolves the request against the Base Path: the bare prefix answers 308 to the prefix with a slash, a path
	 *    outside it a plain 404. A path inside it becomes the Site Path every matcher below takes.
	 * 3. Checks if the incoming request matches any parsed API route schemas.
	 *   - Routes through `ApiRequestPipeline` which performs strict validation.
	 * 4. Falls through to standard `ServerRouteHandler` for explicit static routes, then filesystem
	 *    Pages, endpoint files and Generated Files.
	 *
	 * The Node host maps its native HTTP request into a Web Request before calling this method. The `Request` is
	 * never rewritten, so handlers, middleware and `app.onError` see the public URL, prefix included.
	 */
	public async handleSharedRequest(request: Request, context: ServerRequestContext): Promise<Response> {
		return this.runInRequestBuildScope(() =>
			startupTrace.traceFirstRequest(request, async () => {
				const change = this.runtime.build?.hmr?.getLatestChange() ?? 0;
				const devClientResponse = await this.tryHandleSharedDevClientRequest(request);
				if (devClientResponse) {
					return devClientResponse;
				}

				const mount = resolveMount(new URL(request.url), this.appConfig.basePath);
				if (mount.kind !== 'site') return createMountResponse(mount);

				let requestPath: RequestPath;
				try {
					requestPath = createRequestPath(mount.pathname);
				} catch (error) {
					return await this.apiRequestPipeline.handleError(error, {
						request,
						serverInstance: context.serverInstance,
						errorHandler: context.errorHandler,
					});
				}

				const apiResponse = await this.tryHandleSharedApiRequest(request, context, requestPath.segments);
				if (apiResponse) {
					return await this.injectSharedHmrHtmlResponse(request, apiResponse, change);
				}

				return await this.injectSharedHmrHtmlResponse(
					request,
					await this.routeHandler.handleResponse(request, context, requestPath),
					change,
				);
			}),
		);
	}
}
