import { path } from '@ecopages/file-system/path';
import { getServerModuleBuildCacheOutdir } from '../../../build/server/route-module-build-cache-registry.ts';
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
import { FileSystemServerResponseFactory } from '../http/fs-server-response-factory.ts';
import { FileSystemResponseMatcher } from '../http/fs-server-response-matcher.ts';
import { ServerRouteHandler } from './server-route-handler.ts';
import { createRenderContext } from './render-context.ts';
import { ApiRequestPipeline, type ApiRoutes } from '../http/api-request-pipeline.ts';
import {
	EndpointRouteHandler,
	findExplicitRoutesOnEndpoints,
	type EndpointRequestContext,
	type EndpointRouteHandlerOptions,
} from '../http/endpoint-route-handler.ts';
import { appLogger } from '../../../global/app-logger.ts';
import type {
	IntegrationRenderer,
	PlannedRouteInstance,
} from '../../../route-renderer/orchestration/integration-renderer.ts';
import { parseSegmentPath, type ParsedSegmentPath } from '../../../router/server/segment-path-matcher.ts';
import { isHtmlResponse, withUncachedDevHtml } from '../hmr/hmr-html-response.ts';
import type { EcoPageComponent, EcoPageFile } from '../../../types/contracts.ts';
import { ensureIntegrationRuntimeReady } from '../../../build/app-build-manifest-runtime.ts';
import type { RouteRegistryPageModuleAdapter } from '../../../router/server/route-registry.ts';
import type {
	ApiHandler,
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
	/** When omitted, there is no build-queue scope and no build-input recording. */
	runInRequestBuildScope?: RequestBuildScope;
};

export class ServerRequestPipeline {
	protected readonly appConfig: EcoPagesAppConfig;
	protected readonly runtime: AppRuntime;
	private readonly watchMode: boolean;
	private readonly runInRequestBuildScope: RequestBuildScope;
	protected router!: RouteRegistry;
	protected fileSystemResponseMatcher!: FileSystemResponseMatcher;
	protected routeRendererFactory!: RouteRendererFactory;
	protected routeHandler!: ServerRouteHandler;
	protected readonly apiRequestPipeline: ApiRequestPipeline<Request, unknown>;
	private sharedPageCacheService: PageCacheService | null | undefined;
	/** The one endpoint loader, shared by requests and the build. Production imports the emitted module. */
	private readonly importEndpointModule: EndpointRouteHandlerOptions['importServerModule'] = (filePath) =>
		this.importServerModule<Record<string, unknown>>(filePath);
	private readonly endpointRouteHandler: EndpointRouteHandler;
	/** Warnings already logged, so a dev route refresh repeats none of them. */
	private readonly loggedEndpointWarnings = new Set<string>();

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
			importServerModule: this.importEndpointModule,
			staticOutputDir: this.appConfig.absolutePaths?.distDir,
			appConfig: this.appConfig,
			notFound: (request) => this.routeHandler.handleNoMatch(request),
		});
		this.watchMode = options.watch ?? false;
		this.runInRequestBuildScope = options.runInRequestBuildScope ?? ((operation) => operation());
	}

	/**
	 * Renders one declared path inside the request build scope for a DevSession prewarm.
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
			const response = await this.routeHandler.handleResponse(
				new Request(new URL(pathname, runtimeOrigin).toString(), { method: 'GET' }),
				requestContext,
			);
			await response.arrayBuffer();
		});
	}

	public async initializeRouteHandling(options: {
		staticRoutes: StaticRoute[];
		errorPageLoaders?: ErrorPageLoaders;
		apiHandlers: readonly ApiHandler[];
	}): Promise<void> {
		this.ensureRouteRendererFactory();
		await this.initSharedRouter();
		this.warnExplicitRoutesOnEndpoints(options.apiHandlers);
		this.configureResponseHandlers(options);
	}

	private warnExplicitRoutesOnEndpoints(apiHandlers: readonly ApiHandler[]): void {
		for (const warning of findExplicitRoutesOnEndpoints(apiHandlers, this.router.templateRoutes)) {
			if (!this.loggedEndpointWarnings.has(warning)) {
				this.loggedEndpointWarnings.add(warning);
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
		apiHandlers: readonly ApiHandler[];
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
	 */
	protected async initSharedRouter(): Promise<void> {
		startupTrace.markPhaseStart('route-registry');

		this.router = new RouteRegistry({
			pagesDir: path.join(this.appConfig.rootDir, this.appConfig.srcDir, this.appConfig.pagesDir),
			appConfig: this.appConfig,
			origin: this.runtime.origin,
			templatesExt: this.appConfig.templatesExt,
			buildMode: !this.watchMode,
			pageModuleAdapter: this.createRouteRegistryPageModuleAdapter(),
		});

		await this.router.init();
		this.runtime.router = this.router;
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
		this.routeHandler = new ServerRouteHandler({
			router: this.router,
			fileSystemResponseMatcher: this.fileSystemResponseMatcher,
			endpointRouteHandler: this.endpointRouteHandler,
			explicitStaticRouteMatcher,
		});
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
			fileSystemResponseFactory,
			watchMode: this.watchMode,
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

		const store =
			cacheConfig?.store === 'memory' || !cacheConfig?.store
				? new MemoryCacheStore({ maxEntries: cacheConfig?.maxEntries })
				: cacheConfig.store;

		return new PageCacheService({
			store,
			enabled: true,
			dependencyIndex: requireAppRuntime(this.appConfig).buildInputIndex,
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
			rootDir: this.appConfig.rootDir,
			ensureIntegrationReady: (integrationName) =>
				ensureIntegrationRuntimeReady({ appConfig: this.appConfig, integrationName }),
			importServerModule: (filePath) => this.importServerModule(path.resolve(this.appConfig.rootDir, filePath)),
		});
	}

	private async importServerModule<T = unknown>(filePath: string): Promise<T> {
		return await requireAppRuntime(this.appConfig).moduleLoader.importModule<T>({
			filePath,
			outdir: getServerModuleBuildCacheOutdir(this.appConfig),
			externalPackages: true,
		});
	}

	private async tryHandleSharedDevClientRequest(request: Request): Promise<Response | null> {
		return (await this.runtime.hmr?.tryHandleDevClientRequest(request)) ?? null;
	}

	private tryHandleSharedHmrRequest(request: Request): Response | null {
		return this.runtime.hmr?.tryHandleAssetRequest(request) ?? null;
	}

	private async injectSharedHmrHtmlResponse(response: Response): Promise<Response> {
		const hmrManager = this.runtime.hmr;
		if (!isHtmlResponse(response) || !hmrManager?.isEnabled()) {
			return response;
		}

		return await hmrManager.injectDevClientRuntimes(withUncachedDevHtml(response));
	}

	private async tryHandleSharedApiRequest(
		request: Request,
		context: ServerRequestContext,
		parsedPathSegments: ParsedSegmentPath,
	): Promise<Response | null> {
		return await this.apiRequestPipeline.tryHandle(
			request,
			context.apiRoutes,
			context.serverInstance,
			context.errorHandler,
			parsedPathSegments,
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
	} {
		return {
			router: this.router,
			routeRendererFactory: this.routeRendererFactory,
			importServerModule: this.importEndpointModule,
		};
	}

	public async listStaticGenerationRoutes(input: {
		runtimeOrigin: string;
	}): Promise<readonly StaticGenerationRoute[]> {
		return await this.router.listStaticGenerationRoutes(input);
	}

	/**
	 * Plans the Page Filesystem Routes as the production build does and lists the browser module files the plans
	 * load.
	 *
	 * @remarks
	 * The route instances are the ones the build plans: every Static Path Expansion and exact Page with its Params,
	 * every listed path of a Dynamic Page, and each other dynamic Page as a route template without its `props` hook.
	 * The files are the bundled scripts and the Page and island modules the Integrations add for them, from the same
	 * hydration decisions that emit those modules, so a Page that renders on the server only adds none of its own
	 * imports, and a React island on a Kita Page adds its island module. A route that fails to plan is logged and
	 * left out; its request reports the error. Route handling owns the routes, so a pipeline that never initialized
	 * it plans none.
	 */
	public async planDevBrowserModules(): Promise<string[]> {
		if (!this.router) return [];
		const router = this.router;
		const files = new Set<string>();
		await this.runInRequestBuildScope(async () => {
			const runtimeOrigin = this.runtime.origin;
			const expansions = [
				...(await router.listStaticGenerationRoutes({ runtimeOrigin })),
				...(await router.listDynamicPagePathExpansions({ runtimeOrigin })),
			];
			const expanded = new Set(expansions.map((route) => route.templateRoute.filePath));
			const instances: PlannedRouteInstance[] = [
				...expansions.map((route) => ({ routeFile: route.templateRoute.filePath, params: route.params })),
				...router.templateRoutes
					.filter((route) => route.role === 'page' && !expanded.has(route.filePath))
					.map((route) => ({ routeFile: route.filePath, skipPropsHook: true, isRouteTemplate: true })),
			];
			const instancesByRenderer = new Map<IntegrationRenderer<unknown>, PlannedRouteInstance[]>();
			for (const instance of instances) {
				const renderer = this.routeRendererFactory.getPageRenderer(
					instance.routeFile,
				) as IntegrationRenderer<unknown>;
				instancesByRenderer.set(renderer, [...(instancesByRenderer.get(renderer) ?? []), instance]);
			}
			for (const [renderer, rendererInstances] of instancesByRenderer) {
				const modules = await renderer.planBrowserModules(rendererInstances, {
					onRouteFailure: (instance, error) =>
						appLogger.warn(
							`[dev-transform] Could not plan ${instance.routeFile} for the browser graph scan; its browser modules are discovered on first load: ${error instanceof Error ? error.message : String(error)}`,
						),
				});
				for (const file of modules) files.add(file);
			}
		});
		return [...files];
	}

	/**
	 * Writes the files an Endpoint lists with `paths`.
	 *
	 * @remarks
	 * Route handling owns the routes, so a pipeline that never initialized it has none to export.
	 */
	public async exportStaticEndpoints(runtimeOrigin: string): Promise<void> {
		if (!this.router) return;
		await this.endpointRouteHandler.exportStaticResponses(this.router, runtimeOrigin);
	}

	/**
	 * Processes an incoming WinterCG Web standard Request from the Node adapter.
	 *
	 * 1. Resolves static Hot Module Replacement runtime blobs if development.
	 * 2. Checks if the incoming request matches any parsed API route schemas.
	 *   - Routes through `ApiRequestPipeline` which performs strict validation.
	 * 3. Falls through to standard `ServerRouteHandler` for explicit static routes, then filesystem
	 *    Pages and endpoint files.
	 *
	 * The Node host maps its native HTTP request into a Web Request before calling this method.
	 */
	public async handleSharedRequest(request: Request, context: ServerRequestContext): Promise<Response> {
		return this.runInRequestBuildScope(() =>
			startupTrace.traceFirstRequest(request, async () => {
				let parsedPathSegments: ParsedSegmentPath;
				try {
					parsedPathSegments = parseSegmentPath(new URL(request.url).pathname);
				} catch (error) {
					return await this.apiRequestPipeline.handleError(error, {
						request,
						serverInstance: context.serverInstance,
						errorHandler: context.errorHandler,
					});
				}

				const devClientResponse = await this.tryHandleSharedDevClientRequest(request);
				if (devClientResponse) {
					return devClientResponse;
				}

				const hmrResponse = this.tryHandleSharedHmrRequest(request);
				if (hmrResponse) {
					return hmrResponse;
				}

				const apiResponse = await this.tryHandleSharedApiRequest(request, context, parsedPathSegments);
				if (apiResponse) {
					return await this.injectSharedHmrHtmlResponse(apiResponse);
				}

				const routeResponse = await this.routeHandler.handleResponse(request, context, parsedPathSegments);
				return await this.injectSharedHmrHtmlResponse(routeResponse);
			}),
		);
	}
}
