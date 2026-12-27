import assert from 'node:assert/strict';
import type { Server as NodeHttpServer } from 'node:http';
import { createMiddleware } from '../../middleware/create-middleware.ts';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { z } from 'zod';
import { DevServerGraph } from '../../build/server/dev-server-graph.ts';
import { ECOPAGES_DEV_RESTART_EXIT_CODE } from '../../dev/development-restart.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { appLogger } from '../../global/app-logger.ts';
import type {
	ApiMiddlewareContext,
	ErrorPageTemplateProps,
	Middleware,
	PageParams,
	PageQuery,
	RouteSchema,
	ViewLoader,
} from '../../types/contracts.ts';
import type { ReturnParseCliArgs } from '../../utils/parse-cli-args.ts';
import { defineGet } from '../shared/http/define-api-handler.ts';
import { defineWebSocket } from '../shared/ws/define-websocket.ts';
import { BASE_URL_ENV, getBaseUrl } from '../../utils/base-path.ts';
import { EcopagesApp } from './create-app.ts';
import { anyHostPolicy } from './host-policy.fixture.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';
import { NodeRuntimeHost, type RuntimeHost } from './runtime-host.ts';
import type { NodeServerAdapter, NodeServerAdapterParams } from './server-adapter.ts';
import { createDevHost } from '../../dev.ts';

const cliArgs: ReturnParseCliArgs = {
	preview: false,
	build: false,
	start: true,
	dev: false,
	serveOnly: false,
	keepGoing: false,
};

function createRuntimeHost(stop: () => Promise<void> = async () => {}) {
	const server = { id: 'node-server' } as unknown as NodeHttpServer;
	const runtimeHost: RuntimeHost = {
		start: vi.fn().mockResolvedValue(server),
		stop,
		getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
	};
	return { runtimeHost, server };
}

function createServerAdapter(overrides: Record<string, unknown> = {}): NodeServerAdapter {
	return {
		initialize: async () => {},
		getServerOptions: () => ({ port: 3000, hostname: 'localhost' }),
		completeInitialization: async () => {},
		handleRequest: async () => new Response(null, { status: 204 }),
		handleServerRequest: async () => new Response(null, { status: 204 }),
		buildStatic: async () => {},
		servePreviewOnly: async () => {},
		applyBoundPort: () => {},
		listStaticGenerationRoutes: async () => [],
		dispose: async () => {},
		...overrides,
	} as unknown as NodeServerAdapter;
}

function createTestApp(
	createServerAdapterFactory: (params: NodeServerAdapterParams) => Promise<NodeServerAdapter> = async () =>
		createServerAdapter(),
	stop?: () => Promise<void>,
	appCliArgs: ReturnParseCliArgs = cliArgs,
	serverBundleDir?: string,
) {
	const { runtimeHost, server } = createRuntimeHost(stop);
	const app = new EcopagesApp(
		{
			appConfig: {
				baseUrl: 'http://localhost:3000',
				appRuntime: { origin: 'http://localhost:3000', hmr: null },
			} as never,
			cliArgs: appCliArgs,
			serverBundleDir,
		},
		{ runtimeHost, createServerAdapter: createServerAdapterFactory },
	);
	return { app, runtimeHost, server };
}

describe('EcopagesApp route registration', () => {
	it('requires a complete production dist when started from a production server bundle', async () => {
		let receivedParams: NodeServerAdapterParams | undefined;
		const { app } = createTestApp(
			async (params) => {
				receivedParams = params;
				return createServerAdapter();
			},
			undefined,
			cliArgs,
			'/app/dist/server',
		);
		await app.fetch(new Request('http://localhost:3000/'));
		expect(receivedParams?.requireCompleteDist).toBe(true);
	});

	it('leaves dist completeness unchecked without a production server bundle', async () => {
		let receivedParams: NodeServerAdapterParams | undefined;
		const { app } = createTestApp(async (params) => {
			receivedParams = params;
			return createServerAdapter();
		});
		await app.fetch(new Request('http://localhost:3000/'));
		expect(receivedParams?.requireCompleteDist).toBe(false);
	});

	it('forwards registered handlers, schemas, and middleware to the server adapter', async () => {
		const handler = (_context: unknown) => new Response('ok');
		const middleware: Middleware<Request, unknown> = async (_context, next) => await next();
		const groupMiddleware: Middleware<Request, unknown> = async (_context, next) => await next();
		const routeMiddleware: Middleware<Request, unknown> = async (_context, next) => await next();
		const schema: RouteSchema = {};
		let receivedHandlers: NodeServerAdapterParams['apiHandlers'];
		const { app } = createTestApp(async (params) => {
			receivedHandlers = params.apiHandlers;
			return createServerAdapter();
		});

		app.get('/direct', handler, { middleware: [middleware], schema });
		app.route('/explicit', 'PUT', handler, { schema });
		app.query('/search', handler, { schema });
		app.add({ path: '/prebuilt', method: 'GET', handler, middleware: [middleware], schema });
		app.group(
			'/v1/',
			(routes) =>
				routes
					.post('/items', handler, { middleware: [routeMiddleware], schema })
					.query('/items/search', handler, { schema }),
			{ middleware: [groupMiddleware] },
		);
		app.group({
			prefix: '/v2/',
			middleware: [groupMiddleware],
			routes: [{ path: 'items', method: 'POST', handler, middleware: [routeMiddleware], schema }],
		});

		await app.fetch(new Request('http://localhost:3000/'));

		expect(receivedHandlers?.map(({ path, method }) => ({ path, method }))).toEqual([
			{ path: '/direct', method: 'GET' },
			{ path: '/explicit', method: 'PUT' },
			{ path: '/search', method: 'QUERY' },
			{ path: '/prebuilt', method: 'GET' },
			{ path: '/v1/items', method: 'POST' },
			{ path: '/v1/items/search', method: 'QUERY' },
			{ path: '/v2/items', method: 'POST' },
		]);
		expect(receivedHandlers?.[0]).toMatchObject({ handler, middleware: [middleware], schema });
		expect(receivedHandlers?.[1]).toMatchObject({ handler, schema });
		expect(receivedHandlers?.[2]).toMatchObject({ handler, schema });
		expect(receivedHandlers?.[3]).toMatchObject({ handler, middleware: [middleware], schema });
		expect(receivedHandlers?.[4]).toMatchObject({
			handler,
			middleware: [groupMiddleware, routeMiddleware],
			schema,
		});
		expect(receivedHandlers?.[5]).toMatchObject({ handler, middleware: [groupMiddleware], schema });
		expect(receivedHandlers?.[6]).toMatchObject({
			handler,
			middleware: [groupMiddleware, routeMiddleware],
			schema,
		});
	});

	it('registers app.put, patch, delete, options and head for their own method', async () => {
		const handler = (_context: unknown) => new Response('ok');
		let receivedHandlers: NodeServerAdapterParams['apiHandlers'];
		const { app } = createTestApp(async (params) => {
			receivedHandlers = params.apiHandlers;
			return createServerAdapter();
		});

		app.put('/items', handler).patch('/items', handler).delete('/items', handler);
		app.options('/items', handler).head('/items', handler);
		await app.fetch(new Request('http://localhost:3000/'));

		expect(receivedHandlers?.map(({ path, method }) => ({ path, method }))).toEqual(
			['PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'].map((method) => ({ path: '/items', method })),
		);
	});

	it('answers a group route registered at / at the bare prefix', async () => {
		const handler = (_context: unknown) => new Response('ok');
		let receivedHandlers: NodeServerAdapterParams['apiHandlers'];
		const { app } = createTestApp(async (params) => {
			receivedHandlers = params.apiHandlers;
			return createServerAdapter();
		});

		app.group('/admin', (routes) => routes.get('/', handler));
		app.group({ prefix: '/reports/', routes: [{ path: '/', method: 'GET', handler }] });
		await app.fetch(new Request('http://localhost:3000/'));

		expect(receivedHandlers?.map(({ path }) => path)).toEqual(['/admin', '/reports']);
	});

	it('forwards onInvalid from every way to register a route', async () => {
		const handler = (_context: unknown) => new Response('ok');
		const onInvalid = () => new Response('invalid');
		let receivedHandlers: NodeServerAdapterParams['apiHandlers'];
		const { app } = createTestApp(async (params) => {
			receivedHandlers = params.apiHandlers;
			return createServerAdapter();
		});

		app.post('/direct', handler, { onInvalid });
		app.add({ path: '/prebuilt', method: 'POST', handler, onInvalid });
		app.group('/v1', (routes) => routes.post('/items', handler, { onInvalid }));
		app.group({ prefix: '/v2', routes: [{ path: 'items', method: 'POST', handler, onInvalid }] });
		app.post('/plain', handler);

		await app.fetch(new Request('http://localhost:3000/'));

		expect(receivedHandlers?.slice(0, 4).map((route) => route.onInvalid)).toEqual([
			onInvalid,
			onInvalid,
			onInvalid,
			onInvalid,
		]);
		expect(receivedHandlers?.[4]?.onInvalid).toBeUndefined();
	});

	it('rejects a handler defined without a path', () => {
		const { app } = createTestApp();

		expect(() => app.add(defineGet({ handler: () => new Response('ok') }))).toThrow(
			'The GET handler has no path. Export it from an endpoint file (`*.api.ts`, `.api.tsx`, `.api.js` or `.api.jsx`) under the pages directory, or give it a `path` to register it with app.add().',
		);
	});

	it('keeps the leading-slash error for an empty path passed to app.get', () => {
		const { app } = createTestApp();

		expect(() => app.get('', () => new Response('ok'))).toThrow(
			`Invalid route path for GET: "". Route paths must start with '/'.`,
		);
	});

	it.each([
		['/api', 'users', '/api/users'],
		['/api', '/users', '/api/users'],
		['/api//', '/users', '/api/users'],
		['/api', '*', '/api/*'],
		['/api/', '/', '/api'],
		['/', '/', '/'],
		['/', 'users', '/users'],
	])('joins the group prefix %s and the route path %s to %s in both forms', async (prefix, routePath, expected) => {
		const handler = (_context: unknown) => new Response('ok');
		let receivedHandlers: NodeServerAdapterParams['apiHandlers'];
		const { app } = createTestApp(async (params) => {
			receivedHandlers = params.apiHandlers;
			return createServerAdapter();
		});

		app.group(prefix, (routes) => routes.get(routePath, handler));
		app.group({ prefix, routes: [{ path: routePath, method: 'GET', handler }] });
		await app.fetch(new Request('http://localhost:3000/'));

		expect(receivedHandlers?.map(({ path }) => path)).toEqual([expected, expected]);
	});

	it('rejects a group route defined without a path', () => {
		const { app } = createTestApp();

		expect(() => app.group('/admin', (routes) => routes.get('', () => new Response('ok')))).toThrow(
			'The GET handler in group "/admin" has no path.',
		);

		expect(() =>
			app.group({ prefix: '/admin', routes: [defineGet({ handler: () => new Response('ok') })] }),
		).toThrow(
			'The GET handler in group "/admin" has no path. Export it from an endpoint file (`*.api.ts`, `.api.tsx`, `.api.js` or `.api.jsx`) under the pages directory, or give it a `path` ("/" for the group root) to register it with app.group().',
		);
	});

	it('types inline handlers from the schema and keeps the base type of omitted fields', () => {
		const { app } = createTestApp();
		const body = z.object({ name: z.string() });

		app.post(
			'/api/users/:id',
			(ctx) => {
				expectTypeOf(ctx.body).toEqualTypeOf<{ name: string }>();
				expectTypeOf(ctx.params).toEqualTypeOf<PageParams>();
				expectTypeOf(ctx.query).toEqualTypeOf<PageQuery>();
				return ctx.json({});
			},
			{ schema: { body } },
		);
		app.group('/v1', (routes) =>
			routes.put(
				'/users/:id',
				(ctx) => {
					expectTypeOf(ctx.body).toEqualTypeOf<{ name: string }>();
					expectTypeOf(ctx.params).toEqualTypeOf<PageParams>();
					return ctx.json({});
				},
				{ schema: { body } },
			),
		);
	});

	it('types inline handlers with the context route middleware adds', () => {
		const withSession = createMiddleware((_ctx, next) => next({ session: { userId: 'u1' } }));
		const { app } = createTestApp();

		app.get(
			'/me',
			(ctx) => {
				expectTypeOf(ctx.locals.session).toEqualTypeOf<{ userId: string }>();
				return ctx.json(ctx.locals.session);
			},
			{ middleware: [withSession], schema: { query: z.object({ q: z.string() }) } },
		);
		app.group(
			'/account',
			(routes) =>
				routes.get('/me', (ctx) => {
					expectTypeOf(ctx.locals.session).toEqualTypeOf<{ userId: string }>();
					expectTypeOf(ctx.params).toEqualTypeOf<PageParams>();
					return ctx.json(ctx.locals.session);
				}),
			{ middleware: [withSession] },
		);
	});

	it('types the handler with the context every one of its middleware adds', () => {
		const withSession = createMiddleware((_ctx, next) => next({ session: { userId: 'u1' } }));
		const withLocale = createMiddleware((_ctx, next) => next({ locale: 'en' }));
		const { app } = createTestApp();

		app.get(
			'/me',
			(ctx) => {
				expectTypeOf(ctx.locals.session).toEqualTypeOf<{ userId: string }>();
				expectTypeOf(ctx.locals.locale).toEqualTypeOf<string>();
				return ctx.json({});
			},
			{ middleware: [withSession, withLocale] },
		);
		app.route(
			'/me',
			'GET',
			(ctx) => {
				expectTypeOf(ctx.locals.session).toEqualTypeOf<{ userId: string }>();
				expectTypeOf(ctx.locals.locale).toEqualTypeOf<string>();
				return ctx.json({});
			},
			{ middleware: [withSession, withLocale] },
		);
		app.group(
			'/account',
			(routes) =>
				routes.post(
					'/me',
					(ctx) => {
						expectTypeOf(ctx.locals.session).toEqualTypeOf<{ userId: string }>();
						expectTypeOf(ctx.locals.locale).toEqualTypeOf<string>();
						expectTypeOf(ctx.body).toEqualTypeOf<{ name: string }>();
						return ctx.json({});
					},
					{ schema: { body: z.object({ name: z.string() }) } },
				),
			{ middleware: [withSession, withLocale] },
		);
		app.get(
			'/explicit',
			(ctx) => {
				expectTypeOf(ctx.locals.session).toEqualTypeOf<{ userId: string }>();
				expectTypeOf(ctx.locals.locale).toEqualTypeOf<string>();
				return ctx.json({});
			},
			{ middleware: [withSession, withLocale] },
		);
	});

	it('types inline middleware functions with the base context', () => {
		const withSession = createMiddleware((_ctx, next) => next({ session: { userId: 'u1' } }));
		const { app } = createTestApp();

		app.get('/me', (ctx) => ctx.json({}), {
			middleware: [
				async (ctx, next) => {
					expectTypeOf(ctx).toEqualTypeOf<ApiMiddlewareContext<Request, unknown>>();
					return next();
				},
			],
		});
		const logRequest: Middleware<Request, unknown> = async (ctx, next) => next();
		app.get(
			'/me',
			(ctx) => {
				expectTypeOf(ctx.locals.session).toEqualTypeOf<{ userId: string }>();
				return ctx.json({});
			},
			{ middleware: [withSession, logRequest] },
		);
		app.group(
			'/account',
			(routes) =>
				routes.get('/me', (ctx) => ctx.json({}), {
					middleware: [
						async (ctx, next) => {
							expectTypeOf(ctx).toEqualTypeOf<ApiMiddlewareContext<Request, unknown>>();
							return next();
						},
					],
				}),
			{ middleware: [withSession] },
		);
	});

	it('forwards inline and defined WebSocket routes to the server adapter as given', async () => {
		class PrototypeHandler {
			onConnect() {}
		}
		const inline = new PrototypeHandler();
		let receivedHandlers: NodeServerAdapterParams['websocketHandlers'];
		const { app } = createTestApp(async (params) => {
			receivedHandlers = params.websocketHandlers;
			return createServerAdapter();
		});

		const defined = defineWebSocket({ path: '/ws/defined/:id', onMessage() {} });
		app.websocket('/ws/inline/:id', inline);
		app.websocket(defined);

		await app.fetch(new Request('http://localhost:3000/'));

		expect([...(receivedHandlers?.keys() ?? [])]).toEqual(['/ws/inline/:id', '/ws/defined/:id']);
		expect(receivedHandlers?.get('/ws/inline/:id')).toBe(inline);
		expect(receivedHandlers?.get('/ws/defined/:id')).toBe(defined);
	});

	it.each([Number.POSITIVE_INFINITY, 0, -1, 0.5, 1.5, Number.NaN, 536_870_889, 2 ** 32 + 10, '1024', null])(
		'rejects a WebSocket maxMessageSize of %s, naming the route, the range and the value',
		(size) => {
			const { app } = createTestApp();

			expect(() => app.websocket('/ws', { maxMessageSize: size as number })).toThrow(
				`Invalid "maxMessageSize" of app.websocket("/ws"): ${typeof size === 'string' ? `"${size}"` : size}. Use a whole number of bytes from 1 to 536870888.`,
			);
		},
	);

	it.each([undefined, 1, 536_870_888])('takes a WebSocket maxMessageSize of %s', (size) => {
		const { app } = createTestApp();

		expect(() => app.websocket('/ws', { maxMessageSize: size })).not.toThrow();
	});

	it('answers a missing WebSocket path with the path message', () => {
		const { app } = createTestApp();
		const register = app.websocket as (definition: unknown) => unknown;

		expect(() => register.call(app, undefined)).toThrow(
			'app.websocket(): path must be a string starting with "/", got "undefined".',
		);
	});

	it('rejects a defined WebSocket route whose path has no leading slash', () => {
		const { app } = createTestApp();

		expect(() => app.websocket(defineWebSocket({ path: 'ws/echo' }))).toThrow(
			'app.websocket(): path must be a string starting with "/", got "ws/echo".',
		);
	});

	it('types inline WebSocket params from the path and the context from context()', () => {
		const { app } = createTestApp();

		app.websocket('/ws/chat/:roomId/:file.json', {
			context: ({ params }) => {
				expectTypeOf(params).toEqualTypeOf<{ roomId: string; file: string }>();
				return { roomId: params.roomId };
			},
			onConnect(socket) {
				expectTypeOf(socket.params).toEqualTypeOf<{ roomId: string; file: string }>();
				expectTypeOf(socket.context).toEqualTypeOf<{ roomId: string }>();
			},
		});
		app.websocket('/ws/echo', {
			onMessage(socket) {
				expectTypeOf(socket.context).toEqualTypeOf<undefined>();
			},
		});
	});

	it('registers semantic error page loaders', () => {
		const { app } = createTestApp();
		const notFoundLoader: ViewLoader<ErrorPageTemplateProps> = async () => ({ default: {} as never });
		const serverErrorLoader: ViewLoader<ErrorPageTemplateProps> = async () => ({ default: {} as never });

		app.notFound(notFoundLoader).serverError(serverErrorLoader).forbidden(notFoundLoader);

		expect(app.getErrorPageLoaders()).toEqual({
			notFound: notFoundLoader,
			serverError: serverErrorLoader,
			forbidden: notFoundLoader,
		});
	});
});

describe('EcopagesApp startup', () => {
	it('logs a runtime startup message when no onAppStart callback is registered', async () => {
		const info = vi.spyOn(appLogger, 'info').mockReturnValue(appLogger);
		const { app } = createTestApp();

		try {
			await app.start();

			expect(info.mock.calls[0]?.[0]).toBe('Node server running at http://localhost:3000');
		} finally {
			info.mockRestore();
		}
	});

	it('passes resolved static routes to onAppStart without logging the default message', async () => {
		const info = vi.spyOn(appLogger, 'info').mockReturnValue(appLogger);
		const staticRoutes = [
			{
				requestUrl: 'http://localhost:3000/posts/one',
				pathname: '/posts/one',
				templateRoute: {
					pathname: '/posts/:slug',
					kind: 'dynamic' as const,
					role: 'page' as const,
					filePath: '/project/src/pages/posts/[slug].tsx',
					paramNames: ['slug'],
				},
				params: { slug: 'one' },
			},
		];
		const serverAdapter = createServerAdapter();
		const listStaticGenerationRoutes = vi.fn(function (
			this: NodeServerAdapter & { testRoutes: typeof staticRoutes },
			_input: { runtimeOrigin: string },
		) {
			return Promise.resolve(this.testRoutes);
		});
		Object.assign(serverAdapter, { testRoutes: staticRoutes, listStaticGenerationRoutes });
		const { app } = createTestApp(async () => serverAdapter);
		let receivedRoutes: unknown;

		try {
			await app.start(({ origin, routes }) => {
				expect(origin).toBe('http://localhost:3000');
				receivedRoutes = routes;
			});

			expect(info).not.toHaveBeenCalled();
			expect(receivedRoutes).toEqual([{ pathname: '/posts/one', params: { slug: 'one' } }]);
			expect(listStaticGenerationRoutes).toHaveBeenCalledWith({ runtimeOrigin: 'http://localhost:3000' });
		} finally {
			info.mockRestore();
		}
	});

	it.each([
		{ mode: 'dev', dev: true, baseUrlFromDefault: true, expected: 'http://localhost:47124' },
		{ mode: 'dev', dev: true, baseUrlFromDefault: false, expected: 'http://localhost:3000' },
		{ mode: 'start', dev: false, baseUrlFromDefault: true, expected: 'http://localhost:3000' },
	])(
		'sets baseUrl and getBaseUrl() to the origin it listens on only in $mode with the fallback baseUrl ($baseUrlFromDefault)',
		async ({ dev, baseUrlFromDefault, expected }) => {
			vi.stubEnv(BASE_URL_ENV, 'http://localhost:3000');
			const { runtimeHost } = createRuntimeHost();
			vi.mocked(runtimeHost.getOrigin).mockReturnValue('http://localhost:47124');
			const appConfig = {
				baseUrl: 'http://localhost:3000',
				baseUrlFromDefault,
				appRuntime: { origin: 'http://localhost:3000', hmr: null },
			};
			const app = new EcopagesApp(
				{ appConfig: appConfig as never, cliArgs: { ...cliArgs, dev, start: !dev } },
				{
					runtimeHost,
					createServerAdapter: async () =>
						createServerAdapter({ getServerOptions: () => ({ port: 47123, hostname: 'localhost' }) }),
				},
			);
			vi.spyOn(appLogger, 'info').mockReturnValue(appLogger);

			try {
				await app.start();

				expect(appConfig.baseUrl).toBe(expected);
				expect(getBaseUrl()).toBe(expected);
			} finally {
				vi.restoreAllMocks();
			}
		},
	);

	it('forwards keep-going to static build without starting the HTTP host', async () => {
		const buildStatic = vi.fn().mockResolvedValue(undefined);
		const servePreviewOnly = vi.fn();
		const { app, runtimeHost } = createTestApp(
			async () => createServerAdapter({ buildStatic, servePreviewOnly }),
			undefined,
			{ ...cliArgs, build: true, keepGoing: true, start: false },
		);

		await app.start();

		expect(buildStatic).toHaveBeenCalledWith({ preview: false, keepGoing: true });
		expect(servePreviewOnly).not.toHaveBeenCalled();
		expect(runtimeHost.start).not.toHaveBeenCalled();
	});

	it('serves an existing export in preview serve-only mode without building or starting the app host', async () => {
		const buildStatic = vi.fn();
		const servePreviewOnly = vi.fn().mockResolvedValue('http://localhost:4000');
		const { app, runtimeHost } = createTestApp(
			async () => createServerAdapter({ buildStatic, servePreviewOnly }),
			undefined,
			{ ...cliArgs, preview: true, serveOnly: true, start: false },
		);

		await app.start();

		expect(servePreviewOnly).toHaveBeenCalledOnce();
		expect(buildStatic).not.toHaveBeenCalled();
		expect(runtimeHost.start).not.toHaveBeenCalled();
	});
});

/**
 * An app in development that runs from a dev server graph. `restart` records each exit for a restart, which does not
 * end the test process.
 */
function createDevelopmentTestApp({
	runtimeHost = createRuntimeHost().runtimeHost,
	createAdapter = () => createServerAdapter(),
}: {
	runtimeHost?: RuntimeHost;
	createAdapter?: (graph: DevServerGraph) => NodeServerAdapter;
} = {}) {
	const restart = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
	const graph = new DevServerGraph({} as EcoPagesAppConfig, {
		outdir: '/app/.eco/server-graph/test',
		serverEntryPath: '/app/app.ts',
		sourceConfig: '/app/eco.config.ts',
	});
	let reportChange: ((changedFile: string) => Promise<void>) | undefined;
	const createdAdapters = vi.fn();
	const app = new EcopagesApp(
		{
			appConfig: {
				baseUrl: 'http://localhost:3000',
				appRuntime: { origin: 'http://localhost:3000', hmr: null, devServerGraph: graph },
			} as never,
			cliArgs: { ...cliArgs, start: false, dev: true },
			host: createDevHost(),
		},
		{
			runtimeHost,
			createServerAdapter: async (params) => {
				createdAdapters();
				reportChange = params.onDevelopmentRestart;
				return createAdapter(graph);
			},
		},
	);
	return {
		app,
		restart,
		createdAdapters,
		reportChange: (changedFile: string) => {
			assert.ok(reportChange);
			return reportChange(changedFile);
		},
	};
}

describe('EcopagesApp development restart', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('restarts the dev server once for a change the watcher reports twice', async () => {
		const { app, restart, reportChange } = createDevelopmentTestApp();
		await app.start();

		await reportChange('/app/app.ts');
		await reportChange('/app/app.ts');

		await vi.waitFor(() => expect(restart).toHaveBeenCalledWith(ECOPAGES_DEV_RESTART_EXIT_CODE));
		expect(restart).toHaveBeenCalledOnce();
	});

	it('flushes the 503 to the HTTP request that triggers a restart', async () => {
		const runtimeHost = new NodeRuntimeHost(new NodeHttpRequestBridge());
		const { app, restart } = createDevelopmentTestApp({
			runtimeHost,
			createAdapter: (graph) =>
				createServerAdapter({
					getServerOptions: () => ({ port: 0, hostname: '127.0.0.1', hostPolicy: anyHostPolicy }),
					handleServerRequest: async () => {
						graph.requestRestart('a shared module changed');
						return graph.restartResponse();
					},
				}),
		});

		try {
			const server = await app.start();
			assert.ok(server);
			const origin = runtimeHost.getOrigin(server, { hostname: '127.0.0.1' });
			const response = await fetch(origin);

			expect(response.status).toBe(503);
			expect(await response.text()).toContain('a shared module changed');
			await vi.waitFor(() => expect(restart).toHaveBeenCalledWith(ECOPAGES_DEV_RESTART_EXIT_CODE));
		} finally {
			await app.stop();
		}
	});

	it('answers 503 without starting a new session once it stopped for the restart', async () => {
		const { app, restart, createdAdapters, reportChange } = createDevelopmentTestApp();
		await app.start();
		await reportChange('/app/app.ts');
		await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());

		const response = await app.fetch(new Request('http://localhost:3000/'));

		expect(response.status).toBe(503);
		expect(response.headers.get('Retry-After')).toBe('1');
		expect(await response.text()).toContain('/app/app.ts changed');
		expect(createdAdapters).toHaveBeenCalledOnce();
	});

	it('answers 503 when app.fetch waits for startup and the graph begins restarting', async () => {
		const initializing = Promise.withResolvers<void>();
		const finishInitialization = Promise.withResolvers<void>();
		const { app, restart, reportChange } = createDevelopmentTestApp({
			createAdapter: () =>
				createServerAdapter({
					initialize: async () => {
						initializing.resolve();
						await finishInitialization.promise;
					},
				}),
		});

		const startup = app.start();
		await initializing.promise;
		const response = app.fetch(new Request('http://localhost:3000/'));
		try {
			await reportChange('/app/app.ts');
			finishInitialization.resolve();

			const answered = await response;
			expect(answered.status).toBe(503);
			expect(await answered.text()).toContain('/app/app.ts changed');
			await vi.waitFor(() => expect(restart).toHaveBeenCalledWith(ECOPAGES_DEV_RESTART_EXIT_CODE));
		} finally {
			finishInitialization.resolve();
			await Promise.allSettled([startup, response]);
			await app.stop();
		}
	});

	it('logs nested shutdown failures and still restarts', async () => {
		const nestedError = new Error('nested cleanup failed');
		const stopError = new AggregateError([nestedError, { code: 'E_RESOURCE_CLEANUP' }], 'stop failed');
		const { app, restart, reportChange } = createDevelopmentTestApp({
			runtimeHost: createRuntimeHost(vi.fn().mockRejectedValue(stopError)).runtimeHost,
		});
		const logged: unknown[] = [];
		const errorLog = vi.spyOn(appLogger, 'error').mockImplementation((...args) => {
			logged.push(...args);
			return appLogger;
		});

		try {
			await app.start();
			await reportChange('/src/lib/posts.ts');

			await vi.waitFor(() => expect(restart).toHaveBeenCalledWith(ECOPAGES_DEV_RESTART_EXIT_CODE));
			expect(
				logged.some(
					(argument) =>
						typeof argument === 'string' &&
						argument.includes(stopError.stack ?? '') &&
						argument.includes(nestedError.stack ?? '') &&
						argument.includes('{"code":"E_RESOURCE_CLEANUP"}'),
				),
			).toBe(true);
		} finally {
			errorLog.mockRestore();
		}
	});

	it('logs the cause chain of a wrapped shutdown error', async () => {
		const rootCause = new Error('worker pool did not exit');
		const { app, restart, reportChange } = createDevelopmentTestApp({
			runtimeHost: createRuntimeHost(
				vi.fn().mockRejectedValue(new Error('integration teardown failed', { cause: rootCause })),
			).runtimeHost,
		});
		const logged: string[] = [];
		const errorLog = vi.spyOn(appLogger, 'error').mockImplementation((...args) => {
			logged.push(...args.filter((argument): argument is string => typeof argument === 'string'));
			return appLogger;
		});

		try {
			await app.start();
			await reportChange('/src/lib/posts.ts');

			await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
			expect(logged.some((message) => message.includes(`Caused by: ${rootCause.stack}`))).toBe(true);
		} finally {
			errorLog.mockRestore();
		}
	});
});
