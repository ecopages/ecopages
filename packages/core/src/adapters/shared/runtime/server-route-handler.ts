import { refuseCrossSiteRequest } from '../http/request-origin.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { ExplicitRouteMatch, ExplicitStaticRouteMatcher } from '../http/explicit-static-route-matcher.ts';
import type { RouteMatch } from '../../../router/server/route-registry.ts';
import type { FileSystemResponseMatcher } from '../http/fs-server-response-matcher.ts';
import type { EndpointRequestContext, EndpointRouteHandler } from '../http/endpoint-route-handler.ts';
import type { GeneratedFileRouteHandler } from '../http/generated-file-route-handler.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { isCausedByAbort } from '../../../errors/is-caused-by-abort.ts';
import { HttpError } from '../../../errors/http-error.ts';
import { createRequestPath, type RequestPath } from '../../../router/server/request-path.ts';
import { joinBasePath } from '../../../utils/base-path.ts';
import { routePagePath } from '../../../utils/page-format.ts';
import { prefersMarkdown, withVaryAccept } from '../http/markdown-negotiation.ts';

/** The Site Path of the home page's Markdown twin, since `/` plus `.md` names no file. */
const HOME_TWIN_PATH = '/index.md';

/** The Site Path of the not-found page's Markdown twin. */
const NOT_FOUND_TWIN_PATH = '/404.md';

/**
 * Configuration parameters for ServerRouteHandler.
 */
export interface ServerRouteHandlerParams {
	/** File system router for matching request URLs to route handlers. */
	router: RouteRegistry;
	/** Matcher for handling file system route responses. */
	fileSystemResponseMatcher: FileSystemResponseMatcher;
	/** Answers file system routes whose role is `endpoint`. */
	endpointRouteHandler: EndpointRouteHandler;
	/** Answers file system routes whose role is `file`. */
	generatedFileRouteHandler: GeneratedFileRouteHandler;
	/** Optional matcher for explicit static routes like processed images or sitemaps. */
	explicitStaticRouteMatcher?: ExplicitStaticRouteMatcher;
}

/**
 * Handles HTTP requests and routing for the server.
 *
 * This class manages the request routing flow with a priority-based approach:
 * 1. Explicit static routes (highest priority - intentional mappings like /sitemap.xml)
 * 2. Filesystem Routes
 * 3. Static file fallback (lowest priority - disk serving)
 *
 */
export class ServerRouteHandler {
	private readonly router: RouteRegistry;
	private readonly fileSystemResponseMatcher: FileSystemResponseMatcher;
	private readonly endpointRouteHandler: EndpointRouteHandler;
	private readonly generatedFileRouteHandler: GeneratedFileRouteHandler;
	private readonly explicitStaticRouteMatcher?: ExplicitStaticRouteMatcher;

	/**
	 * Creates a new ServerRouteHandler instance.
	 *
	 * @param params - Configuration parameters
	 */
	constructor({
		router,
		fileSystemResponseMatcher,
		endpointRouteHandler,
		generatedFileRouteHandler,
		explicitStaticRouteMatcher,
	}: ServerRouteHandlerParams) {
		this.router = router;
		this.fileSystemResponseMatcher = fileSystemResponseMatcher;
		this.endpointRouteHandler = endpointRouteHandler;
		this.generatedFileRouteHandler = generatedFileRouteHandler;
		this.explicitStaticRouteMatcher = explicitStaticRouteMatcher;
	}

	/**
	 * Handles HTTP requests from the router adapter.
	 *
	 * Priority-based routing flow:
	 * 1. Check explicit static routes first (e.g., /sitemap.xml, /image.webp from plugins)
	 * 2. Match Filesystem Routes. Static asset requests only match patterns with a literal extension.
	 * 3. Fall back to static file serving from disk
	 *
	 * @param request - The incoming HTTP request, with the public URL its handlers see
	 * @param requestContext - The `app.onError` handler and server an endpoint's errors resolve with
	 * @param requestPath - The request's Site Path, which every matcher matches
	 * @returns HTTP response for the matched route
	 */
	async handleResponse(
		request: Request,
		requestContext: EndpointRequestContext,
		requestPath: RequestPath,
	): Promise<Response> {
		const { pathname } = requestPath;

		try {
			const explicitMatch = this.explicitStaticRouteMatcher?.match(requestPath.segments);

			if (explicitMatch) {
				return await this.handleExplicitMatch(explicitMatch, request, requestPath);
			}

			const fsMatch = this.router.matchPath(requestPath, new URL(request.url).searchParams);

			if (fsMatch && fsMatch.templateRoute.role === 'endpoint') {
				return await this.endpointRouteHandler.handleMatch(fsMatch, request, requestContext);
			}
			if (fsMatch && fsMatch.templateRoute.role === 'file') {
				return await this.negotiateNotFound(
					request,
					await this.answerGeneratedFile(fsMatch, () =>
						this.generatedFileRouteHandler.handleMatch(fsMatch, request, requestPath),
					),
				);
			}

			const refusal = this.refuseCrossSite(request);
			if (refusal) return refusal;
			if (!fsMatch) return await this.negotiateNotFound(request, await this.handleNoMatch(request, requestPath));
			return (
				this.redirectToPagePath(
					request,
					requestPath,
					this.router.pagePathOf(fsMatch.templateRoute, pathname),
				) ?? (await this.handleFilesystemMatch(fsMatch, request, requestContext))
			);
		} catch (error) {
			if (error instanceof HttpError) {
				return error.toResponse();
			}
			throw error;
		}
	}

	/**
	 * Answers a not-found response with the not-found page's Markdown twin, `/404.md`, when the request prefers
	 * Markdown and a Generated File writes that file.
	 *
	 * @remarks
	 * The twin keeps the 404 status, so an agent learns the page is missing and reads where to go next. Every
	 * not-found response to a `GET` or `HEAD` of an app with the twin carries `Vary: Accept`; another method's 404 is
	 * only varied, never replaced. An endpoint's own 404, including a Markdown twin endpoint's, is its answer and never
	 * reaches here. The twin drops the file's `ETag` and answers `Cache-Control: no-cache`, since both describe the
	 * file and not the 404.
	 */
	private async negotiateNotFound(request: Request, response: Response): Promise<Response> {
		if (response.status !== 404) return response;
		if (request.method !== 'GET' && request.method !== 'HEAD') return withVaryAccept(response);
		const path = createRequestPath(NOT_FOUND_TWIN_PATH);
		const url = new URL(request.url);
		url.pathname = joinBasePath(this.router.appConfig.basePath, path.pathname);
		const match = this.router.matchPath(path, url.searchParams);
		if (match?.templateRoute.role !== 'file') return response;
		if (!prefersMarkdown(request.headers.get('Accept'))) return withVaryAccept(response);
		const twinRequest = new Request(url, { method: request.method, headers: { Accept: 'text/markdown' } });
		const twin = await this.answerGeneratedFile(match, () =>
			this.generatedFileRouteHandler.answerFile(match, twinRequest, path),
		);
		if (twin?.status !== 200) return withVaryAccept(response);
		const headers = new Headers(twin.headers);
		headers.delete('ETag');
		headers.set('Cache-Control', 'no-cache');
		return withVaryAccept(new Response(twin.body, { status: 404, headers }));
	}

	/**
	 * Answers a Filesystem Route match, negotiating a Markdown twin when the request prefers it.
	 *
	 * @remarks
	 * Every response for a pathname a twin route matches carries `Vary: Accept`, so a cache never mixes the
	 * twin's response with the HTML response of the same path. A Generated File twin answers only when its file
	 * exists ({@link GeneratedFileRouteHandler.answerFile}): a path its `paths` leaves out keeps the HTML. Only the HTML
	 * answer goes through {@link negotiateNotFound}: a twin's own 404 is the twin's answer.
	 */
	private async handleFilesystemMatch(
		match: RouteMatch,
		request: Request,
		requestContext: EndpointRequestContext,
	): Promise<Response> {
		const answerHtml = async () =>
			await this.negotiateNotFound(request, await this.fileSystemResponseMatcher.handleMatch(match, request));
		const twin = this.matchMarkdownTwin(match.requestedPathname, request);
		if (!twin) return await answerHtml();
		try {
			const twinResponse = prefersMarkdown(request.headers.get('Accept'))
				? await this.answerTwin(twin.match, new Request(twin.url, request), twin.path, requestContext)
				: undefined;
			return withVaryAccept(twinResponse ?? (await answerHtml()));
		} catch (error) {
			if (error instanceof HttpError) return withVaryAccept(error.toResponse());
			throw error;
		}
	}

	/** The twin's response: an endpoint or a Page always answers, a Generated File only for a file it writes. */
	private async answerTwin(
		match: RouteMatch,
		request: Request,
		requestPath: RequestPath,
		requestContext: EndpointRequestContext,
	): Promise<Response | undefined> {
		switch (match.templateRoute.role) {
			case 'endpoint':
				return await this.endpointRouteHandler.handleMatch(match, request, requestContext);
			case 'file':
				return await this.answerGeneratedFile(match, () =>
					this.generatedFileRouteHandler.answerFile(match, request, requestPath),
				);
			default:
				return await this.fileSystemResponseMatcher.handleMatch(match, request);
		}
	}

	/**
	 * Answers a Generated File match, rendering a failure of its module as the app's server error.
	 *
	 * @remarks
	 * Only development runs the module per request, so a bad `paths` list or a throwing `content` fails that request
	 * with a logged 500, as a Page's render error does, instead of escaping the request pipeline.
	 */
	private async answerGeneratedFile<T extends Response | undefined>(
		match: RouteMatch,
		answer: () => Promise<T>,
	): Promise<T | Response> {
		try {
			return await answer();
		} catch (error) {
			if (error instanceof HttpError) throw error;
			return await this.fileSystemResponseMatcher.renderServerError(match.requestedPathname, error);
		}
	}

	/**
	 * @remarks
	 * The twin's Site Path is the matched pathname plus `.md`, `/index.md` for the home page, and its public URL puts
	 * the Base Path before it, so the twin's handler sees a URL under the prefix, as the Page's does.
	 */
	private matchMarkdownTwin(pathname: string, request: Request) {
		if ((request.method !== 'GET' && request.method !== 'HEAD') || pathname.endsWith('.md')) return null;
		const path = createRequestPath(pathname === '/' ? HOME_TWIN_PATH : `${pathname}.md`);
		const url = new URL(request.url);
		url.pathname = joinBasePath(this.router.appConfig.basePath, path.pathname);
		const match = this.router.matchPath(path, url.searchParams);
		return match && { url, path, match };
	}

	/**
	 * The Site Path a request for `requestPath` is answered at when it names a Page, `/docs/intro/` for `/docs/intro`,
	 * the path {@link handleResponse} redirects another spelling to.
	 *
	 * @remarks
	 * `undefined` when no route matches, or the match is an endpoint, a Generated File or a route whose pattern claims
	 * a file extension, none of which is redirected. An explicit static route wins over a Filesystem Route, as in
	 * {@link handleResponse}.
	 */
	resolvePagePath(requestPath: RequestPath): string | undefined {
		const explicitMatch = this.explicitStaticRouteMatcher?.match(requestPath.segments);
		if (explicitMatch) return routePagePath(requestPath.pathname, explicitMatch.claimsFileExtension);
		const fsMatch = this.router.matchPath(requestPath, new URLSearchParams());
		return fsMatch ? this.router.pagePathOf(fsMatch.templateRoute, requestPath.pathname) : undefined;
	}

	/** Answers an explicit static route, which addresses a Page unless its pattern ends in a file extension. */
	private async handleExplicitMatch(
		explicitMatch: ExplicitRouteMatch,
		request: Request,
		requestPath: RequestPath,
	): Promise<Response> {
		const { pathname } = requestPath;
		const pagePath = routePagePath(pathname, explicitMatch.claimsFileExtension);
		try {
			return (
				this.refuseCrossSite(request) ??
				this.redirectToPagePath(request, requestPath, pagePath) ??
				(await this.explicitStaticRouteMatcher!.handleMatch(explicitMatch, request))
			);
		} catch (error) {
			if (error instanceof Response) {
				return error;
			}
			if (isCausedByAbort(error, request.signal)) throw request.signal.reason;
			return await this.fileSystemResponseMatcher.renderServerError(pathname, error);
		}
	}

	/**
	 * Redirects a request for a Page to the path the Page is addressed at, such as `/docs/intro` to `/docs/intro/`, as
	 * a static host serving the build does.
	 *
	 * @remarks
	 * A 308 keeps the method and body, and the query is kept. `pagePath` is `undefined` for a route that is no
	 * extensionless Page, which is never redirected.
	 */
	private redirectToPagePath(
		request: Request,
		requestPath: RequestPath,
		pagePath: string | undefined,
	): Response | undefined {
		if (pagePath === undefined || pagePath === requestPath.pathname) return undefined;
		const location = `${joinBasePath(this.router.appConfig.basePath, pagePath)}${new URL(request.url).search}`;
		return new Response(null, { status: 308, headers: { Location: location } });
	}

	private refuseCrossSite(request: Request): Response | undefined {
		return refuseCrossSiteRequest(request, this.router.appConfig?.csrf);
	}

	/** Answers a path a route owns but does not answer with the app's not-found page, never a file from disk. */
	async renderNotFound(request: Request, requestPath: RequestPath): Promise<Response> {
		const response = await this.fileSystemResponseMatcher.renderNotFound(requestPath.pathname);
		return request.method.toUpperCase() === 'HEAD' ? new Response(null, response) : response;
	}

	/**
	 * Handles requests that do not match any routes.
	 *
	 * This is the final fallback that attempts to serve static files from disk.
	 * If the requested path corresponds to an HTML file or no file is found,
	 * a custom 404 response is returned.
	 *
	 * @param request - The HTTP request to handle
	 * @param requestPath - Its Site Path, which names the file under the output directory
	 * @returns Response from file system or error response
	 * @throws HttpError for standard HTTP errors
	 */
	async handleNoMatch(request: Request, requestPath: RequestPath): Promise<Response> {
		const { pathname } = requestPath;
		try {
			return await this.fileSystemResponseMatcher.handleNoMatch(pathname, request);
		} catch (error) {
			if (error instanceof HttpError) {
				return error.toResponse();
			}
			if (error instanceof Error) {
				this.router.appConfig?.appRuntime?.build?.hmr?.broadcast({ type: 'error', message: error.message });
				appLogger.error('Error handling no match:', error);
			}
			return await this.fileSystemResponseMatcher.renderServerError(pathname, error);
		}
	}
}
