import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type {
	PathsContext,
	RouteMatch,
	RouteParams,
	RouteRegistry,
	TemplateRoute,
} from '../../../router/server/route-registry.ts';
import {
	buildSegmentPath,
	compileSegmentPattern,
	hasLiteralRouteExtension,
	parseSegmentPath,
	segmentPathPatternKey,
	type ParsedSegmentPath,
} from '../../../router/server/segment-path-matcher.ts';
import { isProductionRuntime } from '../../../env.ts';
import {
	API_HANDLER_METHODS,
	type ApiHandler,
	type ApiHandlerMethod,
	type ErrorHandler,
} from '../../../types/contracts.ts';
import { invariant } from '../../../utils/invariant.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { ApiRequestPipeline } from './api-request-pipeline.ts';
import { serveDistFile } from './dist-file-handler.ts';

type EndpointHandler = ApiHandler<string, Request, unknown>;

/** The per-request values an endpoint needs so its errors reach `app.onError`. */
export type EndpointRequestContext = {
	errorHandler?: ErrorHandler<Request, unknown>;
	serverInstance?: unknown;
};

export type EndpointRouteHandlerOptions = {
	apiRequestPipeline: ApiRequestPipeline<Request, unknown>;
	/** The build output an endpoint's listed paths are written to and served from in production. */
	staticOutputDir?: string;
	/** The server-module loader Pages use, so a dev save drops the cached endpoint module. */
	importServerModule: (filePath: string) => Promise<Record<string, unknown>>;
	/** The app config an endpoint's `paths` receives. */
	appConfig: EcoPagesAppConfig;
	/**
	 * The app's not-found response, which a path an endpoint's `paths` does not list gets in development, as the
	 * build output's 404 answers it in production. It never serves a file from disk, which could be an earlier
	 * build's export of a path no longer listed.
	 */
	notFound: (request: Request) => Promise<Response>;
};

type EndpointFile = Pick<TemplateRoute, 'pathname' | 'filePath'>;
type EndpointPaths = (
	context: PathsContext,
) => readonly { params: RouteParams }[] | Promise<readonly { params: RouteParams }[]>;

function readEndpointPaths(module: Record<string, unknown>, route: EndpointFile): EndpointPaths | undefined {
	if (module.paths === undefined) return undefined;
	invariant(typeof module.paths === 'function', `${route.filePath}: the endpoint paths export must be a function.`);
	invariant(
		hasLiteralRouteExtension(compileSegmentPattern(route.pathname, 'filesystem')),
		`${route.filePath}: an endpoint that exports paths needs a literal file extension in its route.`,
	);
	return module.paths as EndpointPaths;
}

/**
 * The URL and decoded path segments of one path an endpoint's `paths` lists, as the build expands it.
 *
 * @remarks
 * The build writes the file the segments name, and development compares a request's segments with them, so both
 * expand a listed path the same way: a catch-all listed as one string such as `'guides/intro'` names two segments.
 */
/**
 * Whether decoded path segments name a file under the output directory: none holds a slash or a backslash, which an
 * encoded `%2F` or `%5C` would put there, and none is `.` or `..`.
 *
 * @remarks
 * The build writes only such paths, and a request is a listed path only when its segments are such a path, so a
 * catch-all can never receive Params the build did not write the file from.
 */
function areFileSegments(segments: readonly string[]): boolean {
	return segments.every((segment) => !/[/\\]/u.test(segment) && segment !== '.' && segment !== '..');
}

function expandListedPath(
	pathname: string,
	params: RouteParams,
	runtimeOrigin: string,
): { url: URL; segments: ParsedSegmentPath } {
	const url = new URL(runtimeOrigin);
	url.pathname = buildSegmentPath(pathname, params, 'filesystem');
	return { url, segments: parseSegmentPath(url.pathname) };
}

function isApiHandler(value: unknown): value is EndpointHandler {
	return (
		typeof value === 'object' &&
		value !== null &&
		'handler' in value &&
		typeof value.handler === 'function' &&
		'method' in value &&
		typeof value.method === 'string'
	);
}

function methodHelperName(method: ApiHandlerMethod): string {
	return `define${method[0]}${method.slice(1).toLowerCase()}`;
}

/**
 * Reads the method handlers an endpoint module exports, keyed in `Allow` header order.
 *
 * @remarks
 * Exports other than the method names are ignored. A method export that is not a method-helper
 * result, is built for another method, or sets `path` fails the load: the file is the one owner of
 * the URL.
 */
export function readEndpointHandlers(
	module: Record<string, unknown>,
	{ filePath, pathname }: EndpointFile,
): ReadonlyMap<ApiHandlerMethod, EndpointHandler> {
	const handlers = new Map<ApiHandlerMethod, EndpointHandler>();

	for (const method of API_HANDLER_METHODS) {
		const value = module[method];
		if (value === undefined) {
			continue;
		}

		const exportName = `${filePath}: the ${method} export of the endpoint "${pathname}"`;
		invariant(
			isApiHandler(value),
			`${exportName} is not a request handler. Build it with ${methodHelperName(method)}().`,
		);
		invariant(
			value.method === method,
			`${exportName} is a ${value.method} handler. Build it with ${methodHelperName(method)}().`,
		);
		invariant(
			!value.path,
			`${exportName} sets path "${value.path}". The file gives the endpoint its path; remove path.`,
		);
		handlers.set(method, value);
	}

	invariant(
		handlers.size > 0,
		`${filePath} defines the endpoint "${pathname}" but exports no request handler. Export at least one of ${API_HANDLER_METHODS.join(', ')}, built with defineGet() or another method helper.`,
	);
	return handlers;
}

/**
 * Lists one warning per Explicit Route registered on the same pathname as an endpoint file.
 *
 * @remarks
 * Explicit Routes match first, so each one keeps its method and the file answers the rest.
 * `:slug` and `[slug]` are the same slot, as are `*` and `[...slug]`.
 */
export function findExplicitRoutesOnEndpoints(
	apiHandlers: readonly Pick<ApiHandler, 'method' | 'path'>[],
	templateRoutes: readonly Pick<TemplateRoute, 'pathname' | 'filePath' | 'role'>[],
): string[] {
	const endpointsByKey = new Map(
		templateRoutes
			.filter((route) => route.role === 'endpoint')
			.map((route) => [segmentPathPatternKey(route.pathname, 'filesystem'), route]),
	);

	return apiHandlers.flatMap(({ method, path }) => {
		const endpoint = endpointsByKey.get(segmentPathPatternKey(path, 'api'));
		return endpoint
			? [
					`The app route ${method} ${path} and the endpoint file ${endpoint.filePath} both answer "${endpoint.pathname}". The app route answers ${method}; the file answers its other methods.`,
				]
			: [];
	});
}

/**
 * Answers a request matched to an endpoint Template Route through the API pipeline.
 *
 * @remarks
 * The module is imported on every request; the server-module loader caches it until a dev save
 * invalidates it. A load error resolves like a handler error, through `app.onError`.
 */
export class EndpointRouteHandler {
	private readonly apiRequestPipeline: ApiRequestPipeline<Request, unknown>;
	private readonly importServerModule: EndpointRouteHandlerOptions['importServerModule'];
	private readonly staticOutputDir: EndpointRouteHandlerOptions['staticOutputDir'];
	private readonly appConfig: EcoPagesAppConfig;
	private readonly notFound: EndpointRouteHandlerOptions['notFound'];

	constructor({
		apiRequestPipeline,
		importServerModule,
		staticOutputDir,
		appConfig,
		notFound,
	}: EndpointRouteHandlerOptions) {
		this.apiRequestPipeline = apiRequestPipeline;
		this.importServerModule = importServerModule;
		this.staticOutputDir = staticOutputDir;
		this.appConfig = appConfig;
		this.notFound = notFound;
	}

	/** The build output, which listing and serving endpoint paths requires. */
	private requireStaticOutputDir(): string {
		invariant(
			this.staticOutputDir !== undefined,
			'Exporting or serving a listed endpoint path requires the build output directory.',
		);
		return this.staticOutputDir;
	}

	/** Exports the GET response of each path explicitly listed by an Endpoint. */
	async exportStaticResponses(router: RouteRegistry, runtimeOrigin: string): Promise<void> {
		for (const route of router.templateRoutes) {
			if (route.role !== 'endpoint') continue;
			const module = await this.importServerModule(route.filePath);
			const paths = readEndpointPaths(module, route);
			if (!paths) continue;
			const staticOutputDir = this.requireStaticOutputDir();
			const get = readEndpointHandlers(module, route).get('GET');
			invariant(get !== undefined, `${route.filePath}: exporting endpoint paths requires a GET handler.`);
			invariant(
				get.middleware === undefined && get.schema === undefined,
				`${route.filePath}: exporting endpoint paths requires a GET handler without middleware or a schema.`,
			);

			for (const { params } of await paths({ appConfig: router.appConfig, runtimeOrigin })) {
				const { url, segments } = expandListedPath(route.pathname, params, runtimeOrigin);
				const match = router.matchRequest(url.href, segments);
				invariant(
					match?.templateRoute.filePath === route.filePath && areFileSegments(segments),
					`${route.filePath}: "${url.pathname}" is not a file path owned by this Endpoint.`,
				);
				const output = path.resolve(staticOutputDir, ...segments);
				invariant(
					path.isWithin(staticOutputDir, output) && !fileSystem.exists(output),
					`${route.filePath}: the endpoint export "${url.pathname}" collides with ${output}.`,
				);
				const response = await this.apiRequestPipeline.execute(new Request(url), match.params, get, undefined);
				invariant(
					response.status === 200,
					`${route.filePath}: exporting "${url.pathname}" requires HTTP 200, got ${response.status}.`,
				);
				fileSystem.write(output, Buffer.from(await response.arrayBuffer()));
			}
		}
	}

	/**
	 * Whether the endpoint's `paths` lists the requested path.
	 *
	 * @remarks
	 * Each listed path is expanded as the build expands it and compared by its decoded segments, so every spelling
	 * of a listed path counts, as production serves the file each spelling decodes to. Development reads `paths` on
	 * each GET or HEAD, so an edit to the list or its data shows without a restart.
	 */
	private async listsPath(paths: EndpointPaths, match: RouteMatch, request: Request): Promise<boolean> {
		const url = new URL(request.url);
		const segments = parseSegmentPath(url.pathname);
		if (!areFileSegments(segments)) return false;
		const requested = segments.join('/');
		const listed = await paths({ appConfig: this.appConfig, runtimeOrigin: url.origin });
		return listed.some(
			({ params }) =>
				expandListedPath(match.templateRoute.pathname, params, url.origin).segments.join('/') === requested,
		);
	}

	/**
	 * Answers HEAD on a listed path in development as production does: production serves the file the build wrote
	 * from the GET response, so HEAD gets that response's status and headers, without a body.
	 */
	private async headOfListedPath(
		request: Request,
		match: RouteMatch,
		handlers: ReadonlyMap<ApiHandlerMethod, EndpointHandler>,
		{ errorHandler, serverInstance }: EndpointRequestContext,
	): Promise<Response> {
		const get = handlers.get('GET');
		invariant(
			get !== undefined,
			`${match.templateRoute.filePath}: exporting endpoint paths requires a GET handler.`,
		);
		const response = await this.apiRequestPipeline.execute(
			new Request(request.url, { method: 'GET', headers: request.headers }),
			match.params,
			get,
			serverInstance,
			errorHandler,
		);
		return new Response(null, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers,
		});
	}

	async handleMatch(match: RouteMatch, request: Request, context: EndpointRequestContext): Promise<Response> {
		const { errorHandler, serverInstance } = context;
		const requestMethod = request.method.toUpperCase();
		let handlers: ReadonlyMap<ApiHandlerMethod, EndpointHandler>;
		let listedPathResponse: Response | undefined;
		try {
			const module = await this.importServerModule(match.templateRoute.filePath);
			handlers = readEndpointHandlers(module, match.templateRoute);
			const paths = readEndpointPaths(module, match.templateRoute);
			if (paths && (requestMethod === 'GET' || requestMethod === 'HEAD')) {
				listedPathResponse = await this.answerListedPathRequest(paths, match, request, handlers, context);
			}
		} catch (error) {
			return await this.apiRequestPipeline.handleError(error, {
				request,
				params: match.params,
				serverInstance,
				errorHandler,
			});
		}
		if (listedPathResponse) return listedPathResponse;

		const method = API_HANDLER_METHODS.find((candidate) => candidate === requestMethod);
		const handler = method && handlers.get(method);
		if (!handler) {
			return new Response(null, { status: 405, headers: { Allow: [...handlers.keys()].join(', ') } });
		}

		return await this.apiRequestPipeline.execute(request, match.params, handler, serverInstance, errorHandler);
	}

	/**
	 * Answers a GET or HEAD of an endpoint that exports `paths` the way the build output answers it, or returns
	 * `undefined` for a listed GET in development, which the handler then answers.
	 *
	 * @remarks
	 * A path whose decoded segments are not file segments is never listed. Production serves the file the build
	 * wrote, or the 404 when there is none. Development answers an unlisted path with the app's 404 and HEAD on a
	 * listed path with the GET response's headers.
	 */
	private async answerListedPathRequest(
		paths: EndpointPaths,
		match: RouteMatch,
		request: Request,
		handlers: ReadonlyMap<ApiHandlerMethod, EndpointHandler>,
		context: EndpointRequestContext,
	): Promise<Response | undefined> {
		if (!areFileSegments(parseSegmentPath(new URL(request.url).pathname))) return await this.notFound(request);
		if (isProductionRuntime()) {
			invariant(
				this.staticOutputDir !== undefined,
				'Serving a listed endpoint path requires the build output directory.',
			);
			return await serveDistFile(request, { distDir: this.staticOutputDir, watchMode: false });
		}
		if (!(await this.listsPath(paths, match, request))) return await this.notFound(request);
		if (request.method.toUpperCase() === 'HEAD')
			return await this.headOfListedPath(request, match, handlers, context);
		return undefined;
	}
}
