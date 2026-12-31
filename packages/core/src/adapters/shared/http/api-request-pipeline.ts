import type { EcoPagesUserConfig } from '../../../config/user-config-types.ts';
import { refuseCrossSiteRequest } from './request-origin.ts';
import { HttpError } from '../../../errors/http-error.ts';
import { PageRenderError, PartialRenderError } from '../../../errors/page-render-error.ts';
import { renderPartialErrorFragment } from '../../../errors/partial-error-fragment.ts';
import { formatErrorChain } from '../../../utils/format-error-chain.ts';
import { createBodyResponse } from './create-body-response.ts';
import { ApiResponseBuilder } from './api-response.ts';
import { flattenMiddleware } from '../../../middleware/create-middleware.ts';
import { runMiddlewareChain } from './run-middleware-chain.ts';
import {
	matchParsedSegmentPath,
	compareSegmentPatterns,
	compileSegmentPattern,
	type SegmentPattern,
	type ParsedSegmentPath,
} from '../../../router/server/segment-path-matcher.ts';
import { DEFAULT_MAX_REQUEST_BODY_SIZE } from '../../../constants.ts';
import { readSchemaBody } from './schema-body.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { isCausedByAbort } from '../../../errors/is-caused-by-abort.ts';
import { validateRequest } from '../../../validation/validate-request.ts';
import { parseSearchParams } from '../../../router/server/parse-search-params.ts';
import type {
	ApiHandler,
	ApiHandlerContext,
	CacheInvalidator,
	ErrorHandler,
	PageParams,
	PageQuery,
	RenderContext,
	RequestValidationIssue,
} from '../../../types/contracts.ts';

/** A route the server answers: one the app registered, or one an Integration returned from `routes()`. */
export type ServedRoute = ApiHandler & {
	/** The name of the Integration the route belongs to. */
	readonly integration?: string;
};

/**
 * API handlers with their patterns parsed and ordered from most to least specific.
 *
 * @remarks Build it with {@link compileApiRoutes} when the handlers are known, so a request only walks the
 * list. The order is that of {@link compareSegmentPatterns}, whoever registered the route: the app, a group or an
 * Integration. Patterns of the same shape keep registration order.
 */
export type ApiRoutes<TRequest extends Request = Request, TServer = unknown> = ReadonlyArray<{
	handler: ApiHandler<string, TRequest, TServer>;
	/** The handler's method, upper-cased; `GET` when the handler names none. */
	method: string;
	pattern: SegmentPattern<'api'>;
}>;

function validatedMiddleware<TRequest extends Request, TServer>(
	handler: ApiHandler<string, TRequest, TServer>,
): ApiHandler<string, TRequest, TServer> {
	flattenMiddleware(handler.middleware, `route ${handler.method} ${handler.path}`);
	return handler;
}

export function compileApiRoutes<TRequest extends Request = Request, TServer = unknown>(
	handlers: readonly ApiHandler<string, TRequest, TServer>[],
): ApiRoutes<TRequest, TServer> {
	return handlers
		.map((handler) => ({
			handler: validatedMiddleware(handler),
			method: (handler.method || 'GET').toUpperCase(),
			pattern: compileSegmentPattern(handler.path, 'api'),
		}))
		.sort((a, b) => compareSegmentPatterns(a.pattern, b.pattern));
}

export type ApiRequestPipelineOptions = {
	getRenderContext: () => RenderContext;
	getCacheService: () => CacheInvalidator | null;
	/** Logs why a view a handler rendered failed, and answers with the app's server error page. */
	renderPageFailure: (request: Request, error: PageRenderError) => Promise<Response>;
	csrf?: EcoPagesUserConfig['csrf'];
	/**
	 * The most bytes a `schema.body` reads, {@link DEFAULT_MAX_REQUEST_BODY_SIZE} when omitted. A bigger body
	 * answers HTTP 413 and `Infinity` sets no limit.
	 */
	getMaxRequestBodySize?: () => number;
};

export class ApiRequestPipeline<TRequest extends Request = Request, TServer = unknown> {
	private readonly getRenderContext: () => RenderContext;
	private readonly getCacheService: () => CacheInvalidator | null;
	private readonly getMaxRequestBodySize: () => number;

	private readonly options: ApiRequestPipelineOptions;

	constructor(options: ApiRequestPipelineOptions) {
		this.options = options;
		this.getRenderContext = options.getRenderContext;
		this.getCacheService = options.getCacheService;
		this.getMaxRequestBodySize = options.getMaxRequestBodySize ?? (() => DEFAULT_MAX_REQUEST_BODY_SIZE);
	}

	/** Matches a request's method and the decoded segments of its Site Path against the `app.ts` routes. */
	match(
		request: TRequest,
		apiRoutes: ApiRoutes<TRequest, TServer>,
		pathSegments: ParsedSegmentPath,
	): { routeConfig: ApiHandler<string, TRequest, TServer>; params: PageParams } | null {
		const method = request.method.toUpperCase();

		for (const { handler, method: routeMethod, pattern } of apiRoutes) {
			if (routeMethod !== method) {
				continue;
			}

			const params = matchParsedSegmentPath(pattern, pathSegments);
			if (params) {
				return { routeConfig: handler, params };
			}
		}

		return null;
	}

	async tryHandle(
		request: TRequest,
		apiRoutes: ApiRoutes<TRequest, TServer>,
		serverInstance: TServer | undefined,
		errorHandler: ErrorHandler<TRequest, TServer> | undefined,
		pathSegments: ParsedSegmentPath,
	): Promise<Response | null> {
		let apiMatch: {
			routeConfig: ApiHandler<string, TRequest, TServer>;
			params: PageParams;
		} | null;
		try {
			apiMatch = this.match(request, apiRoutes, pathSegments);
		} catch (error) {
			return await this.handleError(error, { request, serverInstance, errorHandler });
		}
		if (!apiMatch) {
			return null;
		}

		return await this.execute(request, apiMatch.params, apiMatch.routeConfig, serverInstance, errorHandler);
	}

	async execute(
		request: TRequest,
		params: PageParams,
		routeConfig: ApiHandler<string, TRequest, TServer>,
		serverInstance: TServer | undefined,
		errorHandler?: ErrorHandler<TRequest, TServer>,
	): Promise<Response> {
		let context: ApiHandlerContext<TRequest, TServer> | undefined;

		try {
			const refusal = refuseCrossSiteRequest(request, this.options.csrf, routeConfig.crossSite);
			if (refusal) return refusal;
			context = this.createContext(request, params, serverInstance);
			const schemaResponse = await this.applyRequestSchema(context, routeConfig);
			if (schemaResponse) {
				return schemaResponse;
			}

			return await this.runMiddlewareChain(context, routeConfig);
		} catch (error) {
			return await this.handleError(error, { request, params, serverInstance, errorHandler, context });
		}
	}

	/**
	 * Resolves an error that escaped a handler into a response.
	 *
	 * @remarks
	 * Precedence is a thrown `Response`, then the abort of the request (499), then the app
	 * `onError` handler, then `HttpError.toResponse()`, then an error fragment for a partial that failed to render,
	 * then the server error page for a view that did, then a logged plain 500.
	 * A request aborts when its client leaves, which is no server fault, so an error that abort caused
	 * is neither logged nor passed to `onError`. Any other error is, also after the client left. Runtime adapters
	 * reuse this for errors that escape the whole request pipeline so `app.onError` also covers them.
	 */
	async handleError(
		error: unknown,
		options: {
			request: TRequest;
			params?: PageParams;
			serverInstance: TServer | undefined;
			errorHandler?: ErrorHandler<TRequest, TServer>;
			context?: ApiHandlerContext<TRequest, TServer>;
		},
	): Promise<Response> {
		if (error instanceof Response) return error;
		if (isCausedByAbort(error, options.request.signal)) return new Response(null, { status: 499 });

		if (options.errorHandler) {
			try {
				const context =
					options.context ??
					this.createContext(options.request, options.params ?? {}, options.serverInstance);
				return await options.errorHandler(error, context);
			} catch (handlerError) {
				appLogger.error('[ecopages] Error in custom error handler', handlerError);
			}
		}

		if (error instanceof HttpError) return error.toResponse();
		if (error instanceof PartialRenderError) {
			appLogger.error(
				`[ecopages] Partial render failed at ${new URL(options.request.url).pathname}`,
				formatErrorChain(error),
			);
			return createBodyResponse('html', renderPartialErrorFragment(error), { status: 500 });
		}
		if (error instanceof PageRenderError) return await this.options.renderPageFailure(options.request, error);
		appLogger.error('[ecopages] Error handling request', error);
		return new Response('Internal Server Error', { status: 500 });
	}

	private createContext(
		request: TRequest,
		params: PageParams,
		serverInstance: TServer | undefined,
	): ApiHandlerContext<TRequest, TServer> {
		return {
			request,
			params,
			query: parseSearchParams(new URL(request.url).searchParams),
			response: new ApiResponseBuilder(),
			server: serverInstance as TServer,
			locals: {},
			services: {
				cache: this.getCacheService(),
			},
			...this.getRenderContext(),
		};
	}

	private async applyRequestSchema(
		context: ApiHandlerContext<TRequest, TServer>,
		{ schema, onInvalid }: ApiHandler<string, TRequest, TServer>,
	): Promise<Response | undefined> {
		if (!schema) {
			return undefined;
		}

		const url = new URL(context.request.url);
		const queryParams: PageQuery = parseSearchParams(url.searchParams);
		const headers = Object.fromEntries(context.request.headers);

		const validationResult = await validateRequest(
			{ query: queryParams, headers, params: context.params },
			{ query: schema.query, headers: schema.headers, params: schema.params },
		);

		if (!validationResult.success) return this.validationFailed(context, validationResult.errors, onInvalid);

		const validated = validationResult.data;
		if (validated.query !== undefined) context.query = validated.query as PageQuery;
		if (validated.headers !== undefined) context.headers = validated.headers;
		if (validated.params !== undefined) context.params = validated.params as PageParams;
		return undefined;
	}

	private async validationFailed(
		context: ApiHandlerContext<TRequest, TServer>,
		issues: RequestValidationIssue[],
		onInvalid: ApiHandler<string, TRequest, TServer>['onInvalid'],
	): Promise<Response> {
		if (onInvalid) return await onInvalid(issues, context);
		return context.response.status(400).json({ error: 'Validation failed', issues });
	}

	/**
	 * Parses and validates the body against `schema.body`, when the route declares one.
	 *
	 * @remarks
	 * It runs after the route's middleware, so a middleware that refuses the request answers before any of the
	 * body is read.
	 */
	private async applyBodySchema(
		context: ApiHandlerContext<TRequest, TServer>,
		{ schema, onInvalid }: ApiHandler<string, TRequest, TServer>,
	): Promise<Response | undefined> {
		if (!schema?.body) return undefined;

		const parsedBody = await readSchemaBody(context.request, this.getMaxRequestBodySize());
		if ('status' in parsedBody) {
			const refusal = context.response.status(parsedBody.status);
			return (parsedBody.status === 413 ? refusal.headers({ Connection: 'close' }) : refusal).json({
				error: parsedBody.error,
			});
		}

		const validationResult = await validateRequest({ body: parsedBody.value }, { body: schema.body });
		if (!validationResult.success) return this.validationFailed(context, validationResult.errors, onInvalid);

		const { body } = validationResult.data;
		if (body !== undefined) context.body = body;
		return undefined;
	}

	private async runMiddlewareChain(
		context: ApiHandlerContext<TRequest, TServer>,
		routeConfig: ApiHandler<string, TRequest, TServer>,
	): Promise<Response> {
		const middleware = flattenMiddleware<ApiHandlerContext<TRequest, TServer>>(
			routeConfig.middleware,
			`route ${routeConfig.method} ${routeConfig.path}`,
		);
		return runMiddlewareChain(middleware, context, async () => {
			const bodyResponse = await this.applyBodySchema(context, routeConfig);
			return bodyResponse ?? (await routeConfig.handler(context));
		});
	}
}
