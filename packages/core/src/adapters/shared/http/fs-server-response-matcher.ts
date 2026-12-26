import { appLogger } from '../../../global/app-logger.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { RouteMatch } from '../../../router/server/route-registry.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { PageCacheService } from '../../../page-cache/page-cache-service.ts';
import type { CacheStrategy, RenderResult } from '../../../page-cache/cache.types.ts';
import type { EcoPageComponent } from '../../../types/eco-api-types.ts';
import type { EcoPageFile } from '../../../types/contracts.ts';
import {
	formatPageQuery,
	PageRequestCacheCoordinator,
	type StreamedRenderResult,
} from '../../../page-cache/page-request-cache-coordinator.service.ts';
import type { FileRouteMiddlewareContext } from '../../../types/contracts.ts';
import { flattenMiddleware } from '../../../middleware/create-middleware.ts';
import { FileRouteMiddlewarePipeline } from './file-route-middleware-pipeline.ts';
import type { MiddlewareHandler } from './run-middleware-chain.ts';
import { isCausedByAbort } from '../../../errors/is-caused-by-abort.ts';
import { classifyPageFailure, type PageFailureClassification } from '../../../errors/http-error-page-contract.ts';
import { isDevelopmentRuntime } from '../../../utils/runtime.ts';
import { formatErrorChain } from '../../../utils/format-error-chain.ts';
import type { FileSystemServerResponseFactory } from './fs-server-response-factory.ts';
import type { ErrorPageLoaders } from '../../../types/contracts.ts';
import {
	ErrorPageRenderer,
	logErrorPageFailure,
	type GeneratedFileReader,
} from '../../../route-renderer/error-pages/error-page-renderer.ts';
import { joinBasePath } from '../../../utils/base-path.ts';
import { addVaryField } from '../../../utils/vary-header.ts';
import { FINISHED_HTML_HEADER } from '../../../route-renderer/orchestration/streaming/finished-html-header.ts';
import { serveDistFile } from './dist-file-handler.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { ensureIntegrationRuntimeReady } from '../../../build/app-build-manifest-runtime.ts';
import { findIntegrationForFile } from '../../../plugins/find-integration-for-file.ts';
import { isDynamicPage } from '../../../eco/page-data-hooks.ts';
import { DEV_PAGE_REFETCH_HEADER } from './dev-html.ts';

type FileRouteExecutionPlan = {
	cacheKey: string;
	request: Request;
	pageFilePath: string;
	pageModule: EcoPageFile;
	pageMiddleware: readonly MiddlewareHandler<FileRouteMiddlewareContext>[];
	/**
	 * Whether the Page sets `stream: true`, so its URL answers with a streamed or a finished document. Both name the
	 * header that decides in `Vary`, for a cache that middleware allows to store them.
	 */
	streams: boolean;
	/**
	 * Whether the Page declares `cache: 'dynamic'`, read by {@link isDynamicPage} as everywhere else.
	 *
	 * @remarks
	 * Neither a module-level `cache` export nor the app's default Cache Strategy makes a Page dynamic: its types,
	 * its `props` hook and its layout factories follow its own declaration, so the request and locals do too.
	 */
	isDynamic: boolean;
	/**
	 * Whether the render skips the page cache: a Dynamic Page, a Page that declares no `cache` under a `'dynamic'`
	 * app default, or, in development, the refetch of the open page that follows a hot update
	 * ({@link DEV_PAGE_REFETCH_HEADER}).
	 *
	 * @remarks
	 * The strategy a cached render is stored under comes from its render result, which resolves a `cache` function.
	 */
	bypassCache: boolean;
	localsStore: Record<string, unknown>;
	localsForRender: Record<string, unknown> | undefined;
	/** The request a Dynamic Page's `props` hook receives; a cached render runs without one. */
	requestForRender: Request | undefined;
};

export interface FileSystemResponseMatcherOptions {
	appConfig: EcoPagesAppConfig;
	assetPrefix: string;
	router: RouteRegistry;
	routeRendererFactory: StaticGenerationRendererResolver;
	errorPageLoaders?: ErrorPageLoaders;
	/** Lets a Generated File at `/<status>.html` stand in for the built-in error page of that status. */
	readGeneratedFile?: GeneratedFileReader;
	fileSystemResponseFactory: FileSystemServerResponseFactory;
	watchMode?: boolean;
	/** Files served in place of the output file of the same path, by that path relative to `assetPrefix`. */
	memoryFiles?: ReadonlyMap<string, Buffer>;
	/** Optional cache service. When null, caching is disabled. */
	cacheService?: PageCacheService | null;
	/** Default cache strategy when caching is enabled. @default 'static' */
	defaultCacheStrategy?: CacheStrategy;
}

/**
 * Matches file-system routes to rendered HTML responses.
 *
 * This render pipeline coordinates page module inspection, request-local policy,
 * renderer invocation, middleware execution, cache integration, and fallback
 * error translation.
 */
export class FileSystemResponseMatcher {
	private appConfig: EcoPagesAppConfig;
	private assetPrefix: string;
	private router: RouteRegistry;
	private routeRendererFactory: StaticGenerationRendererResolver;
	private errorPageRenderer: ErrorPageRenderer;
	private fileSystemResponseFactory: FileSystemServerResponseFactory;
	private watchMode: boolean;
	private memoryFiles: ReadonlyMap<string, Buffer> | undefined;
	private pageRequestCacheCoordinator: PageRequestCacheCoordinator;
	private fileRouteMiddlewarePipeline: FileRouteMiddlewarePipeline;

	constructor({
		appConfig,
		assetPrefix,
		router,
		routeRendererFactory,
		errorPageLoaders = {},
		readGeneratedFile,
		fileSystemResponseFactory,
		watchMode = false,
		memoryFiles,
		cacheService = null,
		defaultCacheStrategy = 'static',
	}: FileSystemResponseMatcherOptions) {
		this.appConfig = appConfig;
		this.assetPrefix = assetPrefix;
		this.router = router;
		this.routeRendererFactory = routeRendererFactory;
		this.errorPageRenderer = new ErrorPageRenderer({
			appConfig,
			routeRendererFactory,
			errorPageLoaders,
			readGeneratedFile,
		});
		this.fileSystemResponseFactory = fileSystemResponseFactory;
		this.watchMode = watchMode;
		this.memoryFiles = memoryFiles;
		this.pageRequestCacheCoordinator = new PageRequestCacheCoordinator(
			cacheService,
			defaultCacheStrategy,
			requireAppRuntime(appConfig).requestPipelineMetrics,
		);
		this.fileRouteMiddlewarePipeline = new FileRouteMiddlewarePipeline(cacheService);
	}

	/**
	 * Resolves unmatched paths either as static asset requests or as the custom
	 * not-found page.
	 * @param requestUrl Incoming Site Path, which names the file under the output directory.
	 * @returns Static file response or rendered 404 response.
	 */
	async handleNoMatch(requestUrl: string, request?: Request): Promise<Response> {
		const distRequest =
			request ?? new Request(new URL(joinBasePath(this.appConfig.basePath, requestUrl), this.appConfig.baseUrl));
		return await serveDistFile(distRequest, requestUrl, {
			distDir: this.assetPrefix,
			watchMode: this.watchMode,
			staticFilesOnly: true,
			memoryFiles: this.memoryFiles,
			notFound: () =>
				this.renderClientErrorResponseOrServerError(
					requestUrl,
					{ status: 404, kind: 'notFound', logAsServerError: false },
					undefined,
				),
		});
	}

	/**
	 * Renders the app's not-found page for a path, without serving a file from disk.
	 *
	 * @remarks
	 * A path a route owns but does not answer, such as an endpoint path its `paths` does not list in development,
	 * must not fall back to a file an earlier build left in the output: production serves only what the current
	 * build wrote.
	 */
	async renderNotFound(requestUrl: string): Promise<Response> {
		return await this.renderClientErrorResponseOrServerError(
			requestUrl,
			{ status: 404, kind: 'notFound', logAsServerError: false },
			undefined,
		);
	}

	/**
	 * Handles a matched file-system page route.
	 *
	 * The method inspects page metadata needed for request-time execution,
	 * prepares the renderer invocation, validates middleware/cache constraints,
	 * and delegates caching plus middleware execution to dedicated collaborators.
	 *
	 * @param match Router match result.
	 * @param request Optional incoming request. A synthetic GET request is created when omitted.
	 * @returns Final response for the matched route.
	 * @throws The error of a render that failed because `request` was aborted, which the request pipeline answers without a log.
	 */
	async handleMatch(match: RouteMatch, request?: Request): Promise<Response> {
		try {
			const executionPlan = await this.createExecutionPlan(match, request);

			this.fileRouteMiddlewarePipeline.assertValidConfiguration({
				middleware: executionPlan.pageMiddleware,
				isDynamicPage: executionPlan.isDynamic,
				filePath: executionPlan.pageFilePath,
			});

			const routeRenderer = this.routeRendererFactory.getPageRenderer(executionPlan.pageFilePath);
			const middlewareContext = this.fileRouteMiddlewarePipeline.createContext({
				request: executionPlan.request,
				params: match.params as Record<string, string>,
				locals: executionPlan.localsStore,
			});

			const renderFn = async (): Promise<RenderResult | StreamedRenderResult> => {
				const result = await routeRenderer.execute({
					file: executionPlan.pageFilePath,
					pageModule: executionPlan.pageModule,
					params: match.params,
					query: match.query,
					locals: executionPlan.localsForRender,
					request: executionPlan.requestForRender,
					signal: executionPlan.request.signal,
					nonce: middlewareContext.nonce,
				});
				const rendered = {
					strategy: result.cacheStrategy ?? this.pageRequestCacheCoordinator.getDefaultCacheStrategy(),
					sourceDependencyPaths: result.sourceDependencyPaths,
				};
				if (result.streamed && result.body instanceof ReadableStream) {
					return { ...rendered, html: result.body };
				}
				return { ...rendered, html: await this.pageRequestCacheCoordinator.bodyToString(result.body) };
			};
			const renderResponse = async (): Promise<Response> => {
				const response = await this.pageRequestCacheCoordinator.render({
					cacheKey: executionPlan.cacheKey,
					bypassCache: executionPlan.bypassCache,
					renderFn,
					ifNoneMatch: executionPlan.request.headers.get('If-None-Match'),
				});
				if (executionPlan.streams) addVaryField(response.headers, FINISHED_HTML_HEADER);
				return response;
			};

			return await this.fileRouteMiddlewarePipeline.run({
				middleware: executionPlan.pageMiddleware,
				context: middlewareContext,
				renderResponse,
			});
		} catch (error) {
			if (isCausedByAbort(error, request?.signal)) throw error;
			return await this.renderPageFailure(match.requestedPathname, error);
		}
	}

	/**
	 * Translates a page-pipeline failure into an HTML response whose status matches
	 * the thrown `HttpError`, or 500 for generic failures.
	 *
	 * @remarks
	 * Explicit static routes and filesystem pages share this so client `HttpError`
	 * statuses cannot be collapsed into a server error.
	 */
	async renderServerError(pathname: string, error: unknown): Promise<Response> {
		return this.renderPageFailure(pathname, error);
	}

	private async renderPageFailure(pathname: string, error: unknown): Promise<Response> {
		if (error instanceof Response) {
			return error;
		}
		const classification = classifyPageFailure(error);
		if (classification.status >= 500) {
			return await this.createServerErrorResponse(pathname, classification, error);
		}
		return await this.renderClientErrorResponseOrServerError(pathname, classification, error);
	}

	private async renderClientErrorResponseOrServerError(
		pathname: string,
		classification: PageFailureClassification,
		error: unknown,
	): Promise<Response> {
		try {
			return await this.renderErrorResponse(classification, error);
		} catch (pageError) {
			if (pageError instanceof Response) {
				return pageError;
			}
			return await this.createServerErrorResponse(
				pathname,
				{ status: 500, kind: 'serverError', logAsServerError: true },
				pageError,
			);
		}
	}

	private async renderErrorResponse(classification: PageFailureClassification, error?: unknown): Promise<Response> {
		const result = await this.errorPageRenderer.render({
			kind: classification.kind,
			status: classification.status,
			error,
		});
		return await this.fileSystemResponseFactory.createHtmlErrorResponse(classification.status, result.body);
	}

	/**
	 * Logs a server failure, then renders the server-error page with the classified status.
	 *
	 * @remarks
	 * Non-factory 5xx statuses reuse the server-error page without being rewritten to 500.
	 * A failure while rendering that page falls back to the built-in document at the same
	 * status and never re-enters the custom page path. In development the thrown error's
	 * `message` and `stack` are passed into the page props.
	 */
	private async createServerErrorResponse(
		pathname: string,
		classification: PageFailureClassification,
		error: unknown,
	): Promise<Response> {
		const message = error instanceof Error ? error.message : 'Internal Server Error';
		if (isDevelopmentRuntime() || appLogger.isDebugEnabled()) {
			appLogger.error(`[FileSystemResponseMatcher] ${message} at ${pathname}`, formatErrorChain(error));
		} else {
			appLogger.error(`[FileSystemResponseMatcher] Render error at ${pathname}`, formatErrorChain(error));
		}

		try {
			return await this.renderErrorResponse(classification, error);
		} catch (serverErrorPageError) {
			if (serverErrorPageError instanceof Response) {
				return serverErrorPageError;
			}
			logErrorPageFailure(classification.kind ?? 'serverError', serverErrorPageError);
			const result = this.errorPageRenderer.renderBuiltIn({
				kind: classification.kind ?? 'serverError',
				status: classification.status,
				error,
			});
			return this.fileSystemResponseFactory.createHtmlErrorResponse(classification.status, result.body);
		}
	}

	private async createExecutionPlan(match: RouteMatch, request?: Request): Promise<FileRouteExecutionPlan> {
		const cacheKey = this.pageRequestCacheCoordinator.buildCacheKey({
			pathname: match.requestedPathname,
			query: match.query,
		});
		const resolvedRequest =
			request ??
			new Request(
				new URL(
					`${joinBasePath(this.appConfig.basePath, match.requestedPathname)}${formatPageQuery(match.query)}`,
					this.router.origin,
				).toString(),
				{ method: 'GET' },
			);
		const localsStore: Record<string, unknown> = {};
		const pageFilePath = match.templateRoute.filePath;
		const pageModule = await this.importPageModule(pageFilePath);
		const pageComponent = pageModule.default as EcoPageComponent<unknown>;
		const pageMiddleware = flattenMiddleware<FileRouteMiddlewareContext>(
			pageComponent.middleware,
			`page ${pageFilePath}`,
		);
		const isDynamic = isDynamicPage(pageComponent);
		const bypassCache =
			isDynamic ||
			(pageComponent.cache === undefined &&
				this.pageRequestCacheCoordinator.getDefaultCacheStrategy() === 'dynamic') ||
			(this.watchMode && resolvedRequest.headers.has(DEV_PAGE_REFETCH_HEADER));

		return {
			cacheKey,
			request: resolvedRequest,
			pageFilePath,
			pageModule,
			pageMiddleware,
			isDynamic,
			streams: pageComponent.stream === true,
			bypassCache,
			localsStore,
			localsForRender: isDynamic ? localsStore : undefined,
			requestForRender: isDynamic ? resolvedRequest : undefined,
		};
	}

	/**
	 * Loads the matched page module for request-time inspection.
	 *
	 * The matcher needs access to page-level metadata such as `cache` and
	 * `middleware` before full rendering starts, so it asks the owning route
	 * renderer to load the page module. That preserves integration-specific page
	 * import setup for request-time inspection as well as for full rendering.
	 *
	 * @param filePath Absolute page module path.
	 * @returns Imported page module.
	 */
	private async importPageModule(filePath: string): Promise<EcoPageFile> {
		const integration = findIntegrationForFile(this.appConfig.integrations, filePath);
		if (integration) {
			await ensureIntegrationRuntimeReady({
				appConfig: this.appConfig,
				integrationName: integration.name,
			});
		}
		const routeRenderer = this.routeRendererFactory.getPageRenderer(filePath);
		return routeRenderer.loadPageModule(filePath);
	}

	/**
	 * Get the underlying cache service for external invalidation.
	 */
	getCacheService(): PageCacheService | null {
		return this.pageRequestCacheCoordinator.getCacheService();
	}
}
