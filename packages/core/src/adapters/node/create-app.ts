import { MAX_WEBSOCKET_MESSAGE_SIZE } from '../../constants.ts';
import { appLogger } from '../../global/app-logger.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';

import type {
	ApiHandler,
	ApiHandlerContext,
	ErrorHandler,
	WithMiddlewareLocals,
	MiddlewareList,
	NoMiddlewareList,
	RouteGroupBuilder,
	RouteMethod,
	RouteOptions,
	RouteSchema,
	RouteHandlerContext,
	StaticRoute,
	ErrorPageLoaders,
	EcopagesRouteInfo,
	EcopagesWebSocketHandler,
	WebSocketDefinition,
	WebSocketPathParams,
} from '../../types/contracts.ts';
import { ERROR_PAGE_KIND_BY_STATUS, type HttpErrorPageStatus } from '../../errors/http-error-page-contract.ts';
import {
	formatRuntimeServerStartedMessage,
	type EcopagesRuntimeLabel,
	resolveProcessRuntimeLabel,
} from './runtime-server-started-message.ts';
import type { ReturnParseCliArgs } from '../../utils/parse-cli-args.ts';
import { startupTrace } from '../../diagnostics/startup-trace.ts';
import { resolveRuntimeBinding } from '../shared/runtime/runtime-app-bootstrap.ts';
import { runsAsMainModule, warnWhenBuildStaysOpen } from '../shared/runtime/app-process.ts';
import { waitForWebSocketHooks } from '../shared/ws/node-http-websocket-upgrades.ts';
import { bindRuntimeServer } from '../shared/runtime/bind-runtime-server.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';
import {
	AppStop,
	DEV_RESTART_STOP_LIMITS,
	SERVER_STOP_LIMITS,
	type OnStopCallback,
	type StopLimits,
} from './app-stop.ts';
import { NodeRuntimeHost, type RuntimeHost } from './runtime-host.ts';
import { stopOnSignals } from './stop-signals.ts';
import { NodeServerAdapter, type NodeServerAdapterParams, type NodeServerInstance } from './server-adapter.ts';
import { resolveAppStartRoutes } from '../../utils/ecopages-route-info.ts';
import { formatErrorChain } from '../../utils/format-error-chain.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import {
	resolveStaticView,
	type ErrorPageViewInput,
	type StaticViewInput,
} from '../../build/server/resolve-static-view.ts';
import { invariant } from '../../utils/invariant.ts';
import { setProcessBaseUrl } from '../../utils/base-path.ts';
import type { AppHost, DevHost } from '../app-host.ts';
import type { CacheStore } from '../../types/cache-types.ts';

export interface AppStartInfo {
	origin: string;
	/**
	 * Static-generation routes available when the runtime becomes ready.
	 *
	 * @remarks
	 * Empty when the server adapter has no route registry yet, or when route
	 * resolution fails (failures never block startup). Route resolution completes
	 * before the `onAppStart` callback runs.
	 */
	routes: EcopagesRouteInfo[];
}

export type OnAppStartCallback = (info: AppStartInfo) => void;

export type EcopagesAppRuntimeOptions = {
	appConfig: EcoPagesAppConfig;
	serverOptions?: Record<string, unknown>;
	cliArgs: ReturnParseCliArgs;
	serverBundleDir?: string;
	/** The build and dev capabilities the CLI hands the app ({@link AppHost}); a production start has none. */
	host?: AppHost;
	/** The page cache's store; without one the app keeps pages in memory. */
	cacheStore?: CacheStore;
	/** Whether a production start stops on SIGTERM and SIGINT. `true` by default. */
	stopSignals?: boolean;
};

/**
 * @remarks
 * Tests pass a fake runtime host and server adapter to drive the app lifecycle in isolation.
 */
export type EcopagesAppDependencies = {
	runtimeHost: RuntimeHost;
	createServerAdapter?: (params: NodeServerAdapterParams) => Promise<NodeServerAdapter>;
};

export type RouteGroupDefinition<TRequest extends Request = Request, TServer = unknown> = {
	prefix: string;
	middleware?: MiddlewareList;
	routes: readonly ApiHandler<string, TRequest, TServer>[];
};

type AppSession = {
	adapter: NodeServerAdapter;
	server: NodeServerInstance | undefined;
	allowPortFallback: boolean;
};

type AppLifecycle =
	/** `failed`: the startup failed and its session is released, but no `stop()` has run the `onStop` callbacks yet. */
	| { phase: 'idle' | 'failed' | 'stopped' }
	| { phase: 'starting'; ready: Promise<AppSession>; session?: AppSession }
	| { phase: 'ready'; session: AppSession }
	| { phase: 'stopping'; stopped: Promise<void>; finished: Promise<void> };

/**
 * The path of a route in a group: `users` and `/users` in `/api` or `/api//` are `/api/users`, and `/` is `/api`.
 *
 * @throws When the route has no path, as a handler written for an endpoint file.
 */
function joinGroupPath(prefix: string, method: ApiHandler['method'], routePath: string): string {
	invariant(
		routePath !== '',
		`The ${method} handler in group "${prefix}" has no path. Export it from an endpoint file (\`*.api.ts\`, \`.api.tsx\`, \`.api.js\` or \`.api.jsx\`) under the pages directory, or give it a \`path\` ("/" for the group root) to register it with app.group().`,
	);
	return `${prefix}/${routePath}`.replace(/\/{2,}/gu, '/').replace(/(?<=.)\/$/u, '');
}

export class EcopagesApp implements AsyncDisposable {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly serverOptions: Record<string, unknown>;
	private readonly cliArgs: ReturnParseCliArgs;
	private readonly requireCompleteDist: boolean;
	private readonly stopsOnSignals: boolean;
	private releaseStopSignals?: () => void;
	private readonly stopCallbacks: OnStopCallback[] = [];
	private readonly serverBundleDir: string | undefined;
	private readonly host: AppHost | undefined;
	private readonly cacheStore: CacheStore | undefined;
	private readonly apiHandlers: ApiHandler<string, Request, unknown>[] = [];
	private readonly staticRoutes: StaticRoute[] = [];
	private errorPageLoaders: ErrorPageLoaders = {};
	private errorHandler?: ErrorHandler<Request, unknown>;
	/**
	 * @remarks WebSocket handler contexts vary by registered route and are erased while handlers wait for transport dispatch.
	 */
	private readonly websocketHandlers: Map<string, EcopagesWebSocketHandler<unknown, Record<string, string>>> =
		new Map();
	private onAppStartCallback?: OnAppStartCallback;
	private readonly runtimeLabel: EcopagesRuntimeLabel;
	private readonly runtimeHost: RuntimeHost;
	private readonly createServerAdapter: NonNullable<EcopagesAppDependencies['createServerAdapter']>;
	/** @remarks Initialized by the first `fetch()` or `start()` call and exposed for host-level request middleware. */
	public serverAdapter: NodeServerAdapter | undefined;
	private lifecycle: AppLifecycle = { phase: 'idle' };
	/**
	 * Counts `stop()` calls.
	 *
	 * @remarks
	 * A `start()` or `fetch()` that waits for a running stop compares it after the
	 * wait, so a later `stop()` cancels it instead of sharing the first stop's promise
	 * and letting it start a new session afterwards.
	 */
	private stopCount = 0;

	constructor(options: EcopagesAppRuntimeOptions, dependencies: EcopagesAppDependencies) {
		this.runtimeLabel = resolveProcessRuntimeLabel();
		this.appConfig = options.appConfig;
		this.serverOptions = options.serverOptions || {};
		this.cliArgs = options.cliArgs;
		this.serverBundleDir = options.serverBundleDir;
		this.host = options.host;
		this.cacheStore = options.cacheStore;
		this.requireCompleteDist = this.cliArgs.start && options.serverBundleDir !== undefined;
		this.stopsOnSignals = this.requireCompleteDist && options.stopSignals !== false;
		this.runtimeHost = dependencies.runtimeHost;
		this.createServerAdapter =
			dependencies.createServerAdapter ?? (async (params) => new NodeServerAdapter(params));

		startupTrace.markConfigReady();
	}

	private method(method: ApiHandler['method']): RouteMethod<this, Request, unknown> {
		return (path, handler, options) => this.addRouteHandler(path, method, handler, options);
	}

	readonly get: RouteMethod<this, Request, unknown> = this.method('GET');
	readonly post: RouteMethod<this, Request, unknown> = this.method('POST');
	readonly put: RouteMethod<this, Request, unknown> = this.method('PUT');
	readonly delete: RouteMethod<this, Request, unknown> = this.method('DELETE');
	readonly patch: RouteMethod<this, Request, unknown> = this.method('PATCH');
	readonly options: RouteMethod<this, Request, unknown> = this.method('OPTIONS');
	readonly head: RouteMethod<this, Request, unknown> = this.method('HEAD');
	/** Registers a handler for the QUERY method, not for `ctx.query`. */
	readonly query: RouteMethod<this, Request, unknown> = this.method('QUERY');

	route<
		TSchema extends RouteSchema = RouteSchema,
		TRouteContext extends ApiHandlerContext<Request, unknown> = ApiHandlerContext<Request, unknown>,
		const TMiddleware extends MiddlewareList = NoMiddlewareList,
	>(
		path: string,
		method: ApiHandler['method'],
		handler: (
			context: RouteHandlerContext<TSchema, WithMiddlewareLocals<TRouteContext, TMiddleware>>,
		) => Promise<Response> | Response,
		options?: RouteOptions<TSchema, TMiddleware>,
	): this {
		return this.method(method)(path, handler, options);
	}

	add(handler: ApiHandler<string, Request, unknown>): this {
		invariant(
			handler.path !== '',
			`The ${handler.method} handler has no path. Export it from an endpoint file (\`*.api.ts\`, \`.api.tsx\`, \`.api.js\` or \`.api.jsx\`) under the pages directory, or give it a \`path\` to register it with app.add().`,
		);
		return this.addRouteHandler(handler.path, handler.method, handler.handler, handler);
	}

	/**
	 * @remarks
	 * The typed handler signature is erased here: the request pipeline builds one context per request
	 * and fills its schema fields before the handler runs.
	 */
	private addRouteHandler(
		path: string,
		method: ApiHandler['method'],
		handler: (context: never) => Promise<Response> | Response,
		options?: Pick<ApiHandler, 'middleware' | 'schema' | 'onInvalid' | 'crossSite'>,
	): this {
		invariant(
			typeof path === 'string',
			`Invalid route path for ${method}: expected a string path starting with "/" but received ${Object.prototype.toString.call(path)}. If you're passing a prebuilt ApiHandler, use app.add(handler).`,
		);

		invariant(
			path.startsWith('/'),
			`Invalid route path for ${method}: "${path}". Route paths must start with '/'.`,
		);

		this.apiHandlers.push({
			path,
			method,
			handler: handler as ApiHandler<string, Request, unknown>['handler'],
			middleware: options?.middleware,
			schema: options?.schema,
			onInvalid: options?.onInvalid,
			crossSite: options?.crossSite,
		});
		return this;
	}

	group<
		TContext extends ApiHandlerContext<Request, unknown> = ApiHandlerContext<Request, unknown>,
		const TMiddleware extends MiddlewareList = NoMiddlewareList,
	>(
		prefixOrGroup: string | RouteGroupDefinition<Request, unknown>,
		callback?: (builder: RouteGroupBuilder<Request, unknown, WithMiddlewareLocals<TContext, TMiddleware>>) => void,
		options?: { middleware?: TMiddleware },
	): this {
		if (typeof prefixOrGroup === 'object') {
			return this.registerGroup(prefixOrGroup);
		}

		const groupMiddleware = options?.middleware ?? [];

		const createHandler =
			(
				method: ApiHandler['method'],
			): RouteMethod<
				RouteGroupBuilder<Request, unknown, WithMiddlewareLocals<TContext, TMiddleware>>,
				Request,
				unknown,
				WithMiddlewareLocals<TContext, TMiddleware>
			> =>
			(path, handler, routeOptions) => {
				const combinedMiddleware = [...groupMiddleware, ...(routeOptions?.middleware ?? [])];
				const fullPath = joinGroupPath(prefixOrGroup, method, path);
				this.addRouteHandler(fullPath, method, handler, {
					middleware: combinedMiddleware.length > 0 ? combinedMiddleware : undefined,
					schema: routeOptions?.schema,
					onInvalid: routeOptions?.onInvalid,
					crossSite: routeOptions?.crossSite,
				});
				return builder;
			};

		const builder: RouteGroupBuilder<Request, unknown, WithMiddlewareLocals<TContext, TMiddleware>> = {
			get: createHandler('GET'),
			post: createHandler('POST'),
			put: createHandler('PUT'),
			delete: createHandler('DELETE'),
			patch: createHandler('PATCH'),
			options: createHandler('OPTIONS'),
			head: createHandler('HEAD'),
			query: createHandler('QUERY'),
		};

		callback?.(builder);
		return this;
	}

	private registerGroup(group: RouteGroupDefinition<Request, unknown>): this {
		const groupMiddleware = group.middleware ?? [];

		for (const route of group.routes) {
			const fullPath = joinGroupPath(group.prefix, route.method, route.path);
			const combinedMiddleware = [...groupMiddleware, ...(route.middleware ?? [])];
			this.addRouteHandler(fullPath, route.method, route.handler, {
				middleware: combinedMiddleware.length > 0 ? combinedMiddleware : undefined,
				schema: route.schema,
				onInvalid: route.onInvalid,
				crossSite: route.crossSite,
			});
		}

		return this;
	}

	/**
	 * Register a view for static generation at build time.
	 * The view must have paths defined for dynamic routes.
	 *
	 * @param path - URL path pattern (e.g., '/posts/:slug')
	 * @param view - An imported view, an `eco.page` component, or a view loader
	 * @example
	 * ```typescript
	 * import LoginView from './src/views/login.kita';
	 * import PostView from './src/views/post-view.kita';
	 *
	 * app.static('/login', LoginView)
	 * app.static('/posts/:slug', PostView)
	 * ```
	 */
	static<P>(path: string, view: StaticViewInput<P>): this {
		this.staticRoutes.push({ path, loader: resolveStaticView(this.appConfig, view) });
		return this;
	}

	/**
	 * Registers a semantic HTML error page used when no filesystem `pages/{status}.*`
	 * file exists.
	 */
	errorPage(status: HttpErrorPageStatus, view: ErrorPageViewInput): this {
		const kind = ERROR_PAGE_KIND_BY_STATUS[status];
		this.errorPageLoaders = { ...this.errorPageLoaders, [kind]: resolveStaticView(this.appConfig, view) };
		return this;
	}

	badRequest(view: ErrorPageViewInput): this {
		return this.errorPage(400, view);
	}

	unauthorized(view: ErrorPageViewInput): this {
		return this.errorPage(401, view);
	}

	forbidden(view: ErrorPageViewInput): this {
		return this.errorPage(403, view);
	}

	/**
	 * Registers the not-found page used when no filesystem `pages/404.*` file exists.
	 */
	notFound(view: ErrorPageViewInput): this {
		return this.errorPage(404, view);
	}

	conflict(view: ErrorPageViewInput): this {
		return this.errorPage(409, view);
	}

	/**
	 * Registers the server-error page used when no filesystem `pages/500.*` file exists.
	 */
	serverError(view: ErrorPageViewInput): this {
		return this.errorPage(500, view);
	}

	getErrorPageLoaders(): ErrorPageLoaders {
		return this.errorPageLoaders;
	}

	/**
	 * Register a WebSocket handler for the given path pattern, or a route built with `defineWebSocket()`.
	 *
	 * The runtime adapter handles the HTTP→WebSocket upgrade for this path
	 * and routes lifecycle events to the handler.
	 *
	 * Supports dynamic segments via `:param` syntax. `params` is typed from the pattern's `:name`
	 * segments, `search` holds the query (a key repeated in the URL is an array), and `socket.context`
	 * is typed from what the optional `context()` factory returns.
	 *
	 * One pattern registration matches infinite path variations. For example,
	 * `app.websocket('/ws/chat/:roomId', handler)` matches `/ws/chat/abc`,
	 * `/ws/chat/xyz`, etc. Each connection receives its own `params.roomId`.
	 *
	 * The Node host handles the HTTP-to-WebSocket upgrade without route code depending on the transport.
	 *
	 * @example
	 * ```typescript
	 * app.websocket('/ws/chat/:roomId', {
	 *   async context({ params, search }) {
	 *     const username = Array.isArray(search.username) ? search.username[0] : search.username;
	 *     return { username: username ?? 'anonymous', roomId: params.roomId };
	 *   },
	 *   onConnect(socket) {
	 *     socket.send(`Welcome to room ${socket.context.roomId}`);
	 *   },
	 * });
	 * ```
	 */
	websocket<const TPath extends string, TContext = undefined>(
		path: TPath,
		handler: EcopagesWebSocketHandler<TContext, WebSocketPathParams<TPath>>,
	): this;
	websocket<const TPath extends string, TContext = undefined>(definition: WebSocketDefinition<TPath, TContext>): this;
	websocket(
		pathOrDefinition: string | WebSocketDefinition<string, unknown>,
		inlineHandler?: EcopagesWebSocketHandler<unknown, Record<string, string>>,
	): this {
		const path = typeof pathOrDefinition === 'string' ? pathOrDefinition : pathOrDefinition?.path;
		const handler = typeof pathOrDefinition === 'string' ? inlineHandler : pathOrDefinition;

		invariant(
			typeof path === 'string' && path.startsWith('/'),
			`app.websocket(): path must be a string starting with "/", got "${path}".`,
		);

		/**
		 * Validate the pattern at registration time. Reject empty segments
		 * and duplicate param names early.
		 */
		const segments = path.split('/').filter(Boolean);
		const paramNames = new Set<string>();
		for (const segment of segments) {
			if (segment.startsWith(':')) {
				const paramName = segment.slice(1);
				invariant(
					paramName.length > 0,
					`app.websocket(): invalid pattern "${path}" — empty param name in segment ":${paramName}".`,
				);
				invariant(
					!paramNames.has(paramName),
					`app.websocket(): invalid pattern "${path}" — duplicate param name ":${paramName}".`,
				);
				paramNames.add(paramName);
			}
		}

		invariant(handler !== undefined, `app.websocket(): no handler given for "${path}".`);
		const { maxMessageSize } = handler;
		invariant(
			maxMessageSize === undefined ||
				(Number.isInteger(maxMessageSize) &&
					maxMessageSize >= 1 &&
					maxMessageSize <= MAX_WEBSOCKET_MESSAGE_SIZE),
			`Invalid "maxMessageSize" of app.websocket("${path}"): ${typeof maxMessageSize === 'string' ? `"${maxMessageSize}"` : maxMessageSize}. Use a whole number of bytes from 1 to ${MAX_WEBSOCKET_MESSAGE_SIZE}.`,
		);
		this.websocketHandlers.set(path, handler);
		return this;
	}

	/**
	 * Register a global error handler for all routes.
	 * Useful for logging, monitoring integration, and custom error formatting.
	 *
	 * @remarks
	 * It receives errors thrown by API handlers and their middleware, and errors
	 * that escape the request pipeline. Page render failures render the error
	 * page instead and do not reach it. Client disconnects answer 499 without
	 * calling it.
	 *
	 * @example
	 * ```typescript
	 * app.onError(async (error, ctx) => {
	 *   logger.error(error);
	 *   return ctx.response.status(500).json({ error: 'Something went wrong' });
	 * });
	 * ```
	 */
	onError(handler: ErrorHandler<Request, unknown>): this {
		this.errorHandler = handler;
		return this;
	}

	/**
	 * Adds work that ends with the app, such as closing a database or flushing a queue.
	 *
	 * @remarks
	 * The callbacks run once per stop: on SIGTERM or SIGINT when a build runs in production, for `app.stop()`, also
	 * after a start that failed, and before `ecopages dev` restarts the server. They run one after another, in the
	 * order they were added, once no response is open and no WebSocket hook or page render runs, and before the
	 * Integrations are torn down. One that throws is reported, and the others still run.
	 *
	 * The whole stop has 9 seconds, 3 in a development restart, and a callback that is still running then is cut off
	 * when the process ends. Do not wait for `app.stop()` in one: it waits for the callback.
	 *
	 * @example
	 * ```typescript
	 * app.onStop(() => database.close());
	 * ```
	 */
	onStop(callback: OnStopCallback): this {
		this.stopCallbacks.push(callback);
		return this;
	}

	private resolveRuntimeAssetSetup(): 'start' | 'export' | 'none' {
		const { build, preview, serveOnly } = this.cliArgs;
		if (preview && serveOnly) {
			return 'none';
		}
		return build || preview ? 'export' : 'start';
	}

	private async initializeSession(): Promise<AppSession> {
		const binding = resolveRuntimeBinding({
			cliArgs: this.cliArgs,
			serverOptions: this.serverOptions,
		});
		const runtime = requireAppRuntime(this.appConfig);
		runtime.origin = binding.runtimeOrigin;
		const graph = runtime.devServerGraph;
		if (graph) {
			const dev = this.host?.dev;
			invariant(
				dev !== undefined,
				'The dev server graph runs under ecopages dev, which hands the app its dev host.',
			);
			graph.setRestartHandler((reason) => void this.restartDevelopmentServer(dev, reason));
		}

		const serverAdapter = await this.createServerAdapter({
			runtime,
			runtimeHost: this.runtimeHost,
			appConfig: this.appConfig,
			apiHandlers: this.apiHandlers,
			staticRoutes: this.staticRoutes,
			errorPageLoaders: this.errorPageLoaders,
			errorHandler: this.errorHandler,
			websocketHandlers: this.websocketHandlers.size > 0 ? this.websocketHandlers : undefined,
			options: { watch: binding.watch },
			serveOptions: binding.serveOptions,
			runtimeAssetSetup: this.resolveRuntimeAssetSetup(),
			requireCompleteDist: this.requireCompleteDist,
			allowPortFallback: binding.allowPortFallback,
			host: this.host,
			cacheStore: this.cacheStore,
			onDevelopmentRestart: graph && (async (changedFile) => graph.requestRestart(`${changedFile} changed`)),
		});
		try {
			await serverAdapter.initialize();
		} catch (error) {
			try {
				await serverAdapter.dispose();
			} catch (disposeError) {
				throw new AggregateError([error, disposeError], 'Server adapter initialization and cleanup failed');
			}
			throw error;
		}
		return { adapter: serverAdapter, server: undefined, allowPortFallback: binding.allowPortFallback };
	}

	/**
	 * Boot the server. When `onAppStart` is passed, it runs once the runtime can take traffic.
	 *
	 * @remarks
	 * Resolves without a server when `stop()` is called before startup finishes;
	 * that startup does not continue. It still rejects when the step in flight
	 * fails, such as a bind failure. A call made while `stop()` runs waits for it,
	 * and resolves without a server when another `stop()` arrives in that wait.
	 */
	public async start(onAppStart?: OnAppStartCallback): Promise<NodeServerInstance | void> {
		if (onAppStart) {
			this.onAppStartCallback = onAppStart;
		}
		const current = this.lifecycle;
		if (current.phase === 'stopping' && !(await this.finishesAlone(current))) return;
		if (this.stopsOnSignals) this.releaseStopSignals ??= stopOnSignals(() => this.stopSession(SERVER_STOP_LIMITS));

		return await this.bootServer();
	}

	/** Waits for the stop `running`, and tells whether no other `stop()` was called in that wait. */
	private async finishesAlone(running: Extract<AppLifecycle, { phase: 'stopping' }>): Promise<boolean> {
		const { stopCount } = this;
		await running.finished;
		return this.stopCount === stopCount;
	}

	/** Whether the process runs the app as its main module, so nothing else keeps it running. */
	private ownsProcess(): boolean {
		return this.serverBundleDir !== undefined && runsAsMainModule(this.serverBundleDir);
	}

	private async bootServer(): Promise<NodeServerInstance | void> {
		const session = await this.getReadySession();
		if (!session || !this.isActive(session)) return;
		const current = this.lifecycle;
		if (current.phase === 'starting') {
			await current.ready;
			return this.isActive(session) ? session.server : undefined;
		}
		if (session.server) return session.server;

		const ready = this.runStartup(session).then(() => session);
		const starting: AppLifecycle = { phase: 'starting', ready, session };
		this.lifecycle = starting;
		try {
			await ready;
			if (this.lifecycle === starting) this.lifecycle = { phase: 'ready', session };
		} catch (error) {
			if (this.lifecycle === starting) {
				this.lifecycle = { phase: 'ready', session };
				if (!session.server) this.giveSignalsBack();
			}
			throw error;
		}
		return this.isActive(session) ? session.server : undefined;
	}

	/**
	 * Whether `stop()` has not yet claimed `session`.
	 *
	 * @remarks
	 * `stop()` always replaces the lifecycle, so startup work re-checks this after
	 * each await and abandons a session that is being stopped.
	 */
	private isActive(session: AppSession): boolean {
		const current = this.lifecycle;
		return (current.phase === 'ready' || current.phase === 'starting') && current.session === session;
	}

	/** Resolves `undefined` when `stop()` is called before the session is ready. */
	private async getReadySession(): Promise<AppSession | undefined> {
		const current = this.lifecycle;
		if (current.phase === 'ready') return current.session;
		if (current.phase === 'starting') {
			const session = await current.ready;
			return this.isActive(session) ? session : undefined;
		}
		if (current.phase === 'stopping') {
			return (await this.finishesAlone(current)) ? await this.getReadySession() : undefined;
		}

		const ready = this.initializeSession();
		const starting: AppLifecycle = { phase: 'starting', ready };
		this.lifecycle = starting;
		try {
			const session = await ready;
			if (this.lifecycle !== starting) return undefined;
			this.lifecycle = { phase: 'ready', session };
			this.serverAdapter = session.adapter;
			return session;
		} catch (error) {
			if (this.lifecycle === starting) this.endFailedStartup();
			throw error;
		}
	}

	private async runStartup(session: AppSession): Promise<void> {
		const { build, preview, serveOnly, keepGoing } = this.cliArgs;
		if (preview && serveOnly) {
			const previewOrigin = await session.adapter.servePreviewOnly();
			if (previewOrigin && this.isActive(session)) await this.notifyListening(previewOrigin);
			return;
		}

		if (build || preview) {
			appLogger.debugTime('Building static pages');
			const previewOrigin = await session.adapter.buildStatic({ preview, keepGoing });
			appLogger.debugTimeEnd('Building static pages');
			if (!preview) {
				if (this.ownsProcess()) warnWhenBuildStaysOpen();
				return;
			}
			if (previewOrigin && this.isActive(session)) await this.notifyListening(previewOrigin);
			return;
		}

		startupTrace.beginServerListen();
		const bindingResult = await bindRuntimeServer(this.runtimeHost, {
			serveOptions: {
				...session.adapter.getServerOptions(),
				handleRequest: async (request: Request) => await session.adapter.handleServerRequest(request),
			},
			allowPortFallback: session.allowPortFallback,
			usePortManager: this.cliArgs.dev,
			prompt: this.host?.promptForPort,
		});
		session.server = bindingResult.server;
		if (!this.isActive(session)) return;
		session.adapter.applyBoundPort(bindingResult);
		this.adoptDevOrigin(bindingResult.runtimeOrigin);
		try {
			await session.adapter.completeInitialization(session.server);
		} catch (error) {
			await this.releaseFailedStartup(session, error);
		}
		if (!this.isActive(session)) return;
		await this.notifyListening(requireAppRuntime(this.appConfig).origin);
	}

	/**
	 * Sets `baseUrl` to the origin `ecopages dev` bound, after any port fallback, when neither the config nor
	 * `ECOPAGES_BASE_URL` set it, so absolute URLs built in development, through `appConfig` or `getBaseUrl()`, point
	 * at the running server.
	 */
	private adoptDevOrigin(runtimeOrigin: string): void {
		if (!this.cliArgs.dev || !this.appConfig.baseUrlFromDefault) return;
		this.appConfig.baseUrl = runtimeOrigin;
		setProcessBaseUrl(runtimeOrigin);
	}

	private async releaseFailedStartup(session: AppSession, error: unknown): Promise<never> {
		const errors: unknown[] = [error];
		const failedServer = session.server;
		session.server = undefined;
		try {
			if (failedServer) await this.runtimeHost.stop(failedServer);
		} catch (stopError) {
			errors.push(stopError);
		}
		try {
			await session.adapter.dispose();
		} catch (disposeError) {
			errors.push(disposeError);
		}
		if (this.serverAdapter === session.adapter) this.serverAdapter = undefined;
		if (this.lifecycle.phase === 'starting') this.endFailedStartup();
		if (errors.length > 1) throw new AggregateError(errors, 'Server startup and cleanup failed');
		throw error;
	}

	/** Gives the stop signals back to a program that goes on without the app, once the failed session is released. */
	private endFailedStartup(): void {
		this.lifecycle = { phase: 'failed' };
		this.giveSignalsBack();
	}

	private giveSignalsBack(): void {
		this.releaseStopSignals?.();
		this.releaseStopSignals = undefined;
	}

	private logServerStarted(origin: string): void {
		appLogger.info(formatRuntimeServerStartedMessage(this.runtimeLabel, origin));
	}

	private async notifyListening(origin: string): Promise<void> {
		const normalizedOrigin = origin.replace(/\/$/, '');

		startupTrace.markServerListening();

		const restartReason = this.host?.dev?.takeRestartReason();
		if (restartReason) appLogger.info(`Development server restarted (${restartReason}).`);

		if (!this.onAppStartCallback) {
			this.logServerStarted(normalizedOrigin);
			return;
		}

		await this.invokeAppStartCallback(normalizedOrigin);
	}

	/**
	 * Resolves routes exposed on {@link AppStartInfo}.
	 *
	 * @remarks
	 * Uses the initialized server adapter's route lister when one is available.
	 */
	private async resolveAppRoutes(): Promise<EcopagesRouteInfo[]> {
		const serverAdapter = this.serverAdapter;
		return resolveAppStartRoutes({
			listStaticGenerationRoutes: serverAdapter
				? (input) => serverAdapter.listStaticGenerationRoutes(input)
				: undefined,
			runtimeOrigin: this.appConfig.baseUrl,
		});
	}

	private async invokeAppStartCallback(origin: string): Promise<void> {
		let routes: EcopagesRouteInfo[] = [];
		try {
			routes = await this.resolveAppRoutes();
		} catch (error) {
			appLogger.debug(
				'Failed to resolve app start routes; continuing with empty routes',
				error instanceof Error ? error.message : String(error),
			);
		}

		this.onAppStartCallback?.({ origin, routes });
	}

	/**
	 * Stops the application server, runs the {@link onStop} callbacks and releases runtime resources.
	 *
	 * @remarks
	 * It closes every open connection at once. With `force` set to `false`, open requests may first finish for up to 6
	 * seconds, as they may on a stop signal. WebSocket hooks and page renders get as long either way.
	 * During startup it waits for the step in flight, which then stops, and releases whatever that step created.
	 *
	 * It rejects when a step failed, or when the stop takes longer than 9 seconds. Whatever did not end by then goes on,
	 * and a later `start()` waits for it.
	 */
	public stop(force = true): Promise<void> {
		return this.stopSession(SERVER_STOP_LIMITS, { force });
	}

	private stopSession(limits: StopLimits, { force = false } = {}): Promise<void> {
		this.stopCount += 1;
		const current = this.lifecycle;
		if (current.phase === 'idle' || current.phase === 'stopped') return Promise.resolve();
		if (current.phase === 'stopping') return current.stopped;

		const stop = new AppStop(limits);
		const finished = Promise.resolve().then(() =>
			this.disposeSession(current, stop, force ? 0 : limits.openWorkMs),
		);
		const stopped = stop.withinLimit(finished);
		this.lifecycle = { phase: 'stopping', stopped, finished };
		return stopped;
	}

	private async disposeSession(
		current: Exclude<AppLifecycle, { phase: 'stopping' }>,
		stop: AppStop,
		drainResponsesForMs: number,
	): Promise<void> {
		const claimed = 'session' in current ? current.session : undefined;
		const session = current.phase === 'starting' ? await current.ready.catch(() => claimed) : claimed;

		const server = session?.server;
		if (server) {
			session.server = undefined;
			await stop.step('an open request', () => this.runtimeHost.stop(server, { drainResponsesForMs }));
			await stop.waitForOpenWork('a WebSocket hook', waitForWebSocketHooks(server), stop.limits.hooksMs);
		}
		const { pageCache } = requireAppRuntime(this.appConfig);
		await stop.waitForOpenWork('a page render', pageCache?.waitForRenders());
		await stop.runCallbacks(this.stopCallbacks);
		if (session) {
			await stop.step('the teardown of the Integrations', () => session.adapter.dispose());
			if (this.serverAdapter === session.adapter) this.serverAdapter = undefined;
		}
		this.lifecycle = { phase: 'stopped' };
		this.giveSignalsBack();
		stop.finish();
	}

	public async [Symbol.asyncDispose](): Promise<void> {
		await this.stop(true);
	}

	/**
	 * Handles a standard Web request without requiring a bound network server.
	 * This is the primary interoperability surface for embedding Ecopages inside
	 * other runtimes and frameworks.
	 *
	 * @remarks
	 * Once its dev server graph is restarting, the app answers 503 and starts no session: it stopped, or is stopping,
	 * for the restart, and the CLI supervisor relaunches the dev child.
	 */
	public async fetch(request: Request): Promise<Response> {
		const graph = requireAppRuntime(this.appConfig).devServerGraph;
		const restarting = graph?.restartResponse();
		if (restarting) return restarting;
		const session = await this.getReadySession();
		const restartedWhileWaiting = graph?.restartResponse();
		if (restartedWhileWaiting) return restartedWhileWaiting;
		invariant(session !== undefined, 'The app was stopped before it could handle the request.');
		return session.adapter.handleRequest(request);
	}

	/**
	 * Stops the app and exits with the code the CLI supervisor relaunches the dev child for.
	 *
	 * @remarks
	 * It runs as the graph's restart handler only. The Project Watcher asks the graph for the restart, as an import of a
	 * stale module of `app.ts`'s graph does, so a change both report, or one save reported twice, restarts once.
	 */
	private async restartDevelopmentServer(dev: DevHost, reason: string): Promise<void> {
		appLogger.info(`Restarting the development server (${reason})...`);
		try {
			await this.stopSession(DEV_RESTART_STOP_LIMITS);
		} catch (error) {
			appLogger.error(`Failed to stop the development server before restart: ${formatErrorChain(error)}`);
		}
		dev.exitForRestart();
	}
}

export function createNodeApp(options: EcopagesAppRuntimeOptions): EcopagesApp {
	return new EcopagesApp(options, {
		runtimeHost: new NodeRuntimeHost(new NodeHttpRequestBridge()),
	});
}
