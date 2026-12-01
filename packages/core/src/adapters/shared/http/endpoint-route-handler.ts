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
	 * The response to a request no route answers, which a path an endpoint's `paths` does not list gets in
	 * development, as the build output's 404 answers it in production.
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

/** Whether two sets of Params name the same path: the same names, each with the same value or values. */
function sameParams(left: RouteParams, right: RouteParams): boolean {
	const names = Object.keys(left);
	if (names.length !== Object.keys(right).length) return false;
	return names.every((name) => {
		const [a, b] = [left[name], right[name]];
		return Array.isArray(a) || Array.isArray(b)
			? Array.isArray(a) &&
					Array.isArray(b) &&
					a.length === b.length &&
					a.every((value, i) => String(value) === String(b[i]))
			: b !== undefined && String(a) === String(b);
	});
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
				const url = new URL(runtimeOrigin);
				url.pathname = buildSegmentPath(route.pathname, params, 'filesystem');
				const segments = parseSegmentPath(url.pathname);
				const match = router.matchRequest(url.href, segments);
				invariant(
					match?.templateRoute.filePath === route.filePath &&
						segments.every((segment) => !/[/\\]/u.test(segment) && segment !== '.' && segment !== '..'),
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
	 * Whether the endpoint's `paths` lists the Params the request matched.
	 *
	 * @remarks
	 * The matched Params are decoded, so every spelling of a listed path counts, as production serves the file each
	 * spelling decodes to. Development reads `paths` on each GET or HEAD, so an edit to the list or its data shows
	 * without a restart.
	 */
	private async listsPath(paths: EndpointPaths, match: RouteMatch, request: Request): Promise<boolean> {
		const runtimeOrigin = new URL(request.url).origin;
		const listed = await paths({ appConfig: this.appConfig, runtimeOrigin });
		return listed.some(({ params }) => sameParams(params, match.params));
	}

	async handleMatch(match: RouteMatch, request: Request, context: EndpointRequestContext): Promise<Response> {
		const { errorHandler, serverInstance } = context;
		const requestMethod = request.method.toUpperCase();
		const readsFile = requestMethod === 'GET' || requestMethod === 'HEAD';
		let handlers: ReadonlyMap<ApiHandlerMethod, EndpointHandler>;
		let paths: EndpointPaths | undefined;
		let listed = true;
		try {
			const module = await this.importServerModule(match.templateRoute.filePath);
			handlers = readEndpointHandlers(module, match.templateRoute);
			paths = readEndpointPaths(module, match.templateRoute);
			if (paths && readsFile && !isProductionRuntime()) listed = await this.listsPath(paths, match, request);
		} catch (error) {
			return await this.apiRequestPipeline.handleError(error, {
				request,
				params: match.params,
				serverInstance,
				errorHandler,
			});
		}

		if (paths && readsFile && isProductionRuntime()) {
			invariant(
				this.staticOutputDir !== undefined,
				'Serving a listed endpoint path requires the build output directory.',
			);
			return await serveDistFile(request, { distDir: this.staticOutputDir, watchMode: false });
		}
		if (!listed) return await this.notFound(request);
		const method = API_HANDLER_METHODS.find((candidate) => candidate === requestMethod);
		const handler = method && handlers.get(method);
		if (!handler) {
			return new Response(null, { status: 405, headers: { Allow: [...handlers.keys()].join(', ') } });
		}

		return await this.apiRequestPipeline.execute(request, match.params, handler, serverInstance, errorHandler);
	}
}
