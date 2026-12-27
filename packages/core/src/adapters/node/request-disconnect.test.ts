import { spawnSync } from 'node:child_process';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { eco } from '../../eco/eco.ts';
import { ClientDisconnectedError } from '../../errors/client-disconnected-error.ts';
import { appLogger } from '../../global/app-logger.ts';
import { MemoryCacheStore } from '../../page-cache/memory-cache-store.ts';
import { PageCacheService } from '../../page-cache/page-cache-service.ts';
import {
	createStreamingApp,
	type TestBoundaryProps,
} from '../../route-renderer/orchestration/integration-renderer.test-fixtures.ts';
import type { StaticGenerationRendererResolver } from '../../route-renderer/route-renderer.ts';
import type { RouteMatch, RouteRegistry } from '../../router/server/route-registry.ts';
import type { EcoPageComponent } from '../../types/eco-api-types.ts';
import type { ApiHandlerContext, EcoComponent, RenderContext } from '../../types/contracts.ts';
import { ApiRequestPipeline, compileApiRoutes } from '../shared/http/api-request-pipeline.ts';
import { FileSystemServerResponseFactory } from '../shared/http/fs-server-response-factory.ts';
import { FileSystemResponseMatcher } from '../shared/http/fs-server-response-matcher.ts';
import { anyHostPolicy } from './host-policy.fixture.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';
import { NodeRuntimeHost } from './runtime-host.ts';
import { requestPathOf } from '../../router/server/request-path.test-utils.ts';

const FILE = path.resolve('/app/pages/report.tsx');

const http = (method: string, url = '/', headers = '', body = '') =>
	`${method} ${url} HTTP/1.1\r\nHost: localhost\r\n${headers}\r\n${body}`;

function watchReports() {
	const logged = [
		vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger),
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger),
	];
	const unhandled = vi.fn();
	process.on('unhandledRejection', unhandled);
	return {
		/** What was logged or left unhandled, once everything the disconnect started has settled. */
		settled: async () => {
			await delay(50);
			process.off('unhandledRejection', unhandled);
			return [...logged, unhandled].flatMap((spy) => spy.mock.calls);
		},
	};
}

async function serve(handleRequest: (request: Request) => Promise<Response>) {
	const host = new NodeRuntimeHost(new NodeHttpRequestBridge());
	const requests: Request[] = [];
	const server = await host.start({
		hostname: '127.0.0.1',
		port: 0,
		hostPolicy: anyHostPolicy,
		handleRequest: (request) => {
			requests.push(request);
			return handleRequest(request);
		},
	});
	const closed: Promise<void>[] = [];
	server.on('connection', (socket) => {
		closed.push(new Promise((resolve) => socket.once('close', () => resolve())));
	});
	return {
		requests,
		open: async (text: string): Promise<Socket & { received: string }> => {
			const socket = Object.assign(connect((server.address() as AddressInfo).port, '127.0.0.1'), {
				received: '',
			});
			socket.on('data', (chunk) => (socket.received += chunk));
			socket.write(text);
			return socket;
		},
		/** Settles once the server saw every connection close. */
		closed: () => Promise.all(closed),
		[Symbol.asyncDispose]: () => host.stop(server),
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('request.signal over the Node server', () => {
	const NEVER = () => new Promise<never>(() => {});

	it.each([
		['before the handler answered', http('GET'), NEVER],
		['during a HEAD request', http('HEAD'), NEVER],
		['during an upload nobody reads', http('POST', '/', 'Content-Length: 100\r\n', 'part'), NEVER],
		[
			'while the response streams',
			http('GET'),
			async () =>
				new Response(new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array(1)) })),
		],
	])('aborts when the client closes the connection %s', async (_when, text, handle) => {
		const reports = watchReports();
		await using server = await serve(handle);
		const client = await server.open(text);
		await vi.waitFor(() => expect(server.requests).toHaveLength(1));
		expect(server.requests[0]!.signal.aborted).toBe(false);

		client.destroy();

		await vi.waitFor(() => expect(server.requests[0]!.signal.reason).toBeInstanceOf(ClientDisconnectedError));
		expect(await reports.settled()).toEqual([]);
	});

	it('fails the read of an interrupted upload with the reason of the signal', async () => {
		const read = Promise.withResolvers<unknown>();
		await using server = await serve(async (request) => {
			await request.text().catch(read.resolve);
			return new Response(null);
		});
		const client = await server.open(http('POST', '/', 'Content-Length: 100\r\n', 'part'));
		await vi.waitFor(() => expect(server.requests).toHaveLength(1));

		client.destroy();

		expect(await read.promise).toBeInstanceOf(ClientDisconnectedError);
		expect(server.requests[0]!.signal.reason).toBe(await read.promise);
	});

	it.each([
		['a GET', http('GET'), 200],
		['a HEAD', http('HEAD'), 200],
		['a POST', http('POST', '/', 'Content-Length: 4\r\n', 'body'), 200],
		['an upload refused before it was complete', http('POST', '/', 'Content-Length: 100\r\n', 'part'), 413],
	])('stays quiet when the connection closes after %s was answered in full', async (_kind, text, status) => {
		await using server = await serve(async () => new Response('done', { status }));
		const client = await server.open(text);
		await vi.waitFor(() => expect(client.received).toContain(`HTTP/1.1 ${status}`));

		client.destroy();
		await server.closed();

		expect(server.requests[0]!.signal.aborted).toBe(false);
	});

	it('aborts only the unfinished request of a kept-alive connection', async () => {
		await using server = await serve(async (request) =>
			request.url.endsWith('/slow') ? await NEVER() : new Response('done'),
		);
		const client = await server.open(http('GET', '/first'));
		await vi.waitFor(() => expect(client.received).toContain('done'));
		client.write(http('GET', '/slow'));
		await vi.waitFor(() => expect(server.requests).toHaveLength(2));
		expect(server.requests[0]!.signal.aborted).toBe(false);

		client.destroy();
		await server.closed();

		expect(server.requests.map((request) => request.signal.aborted)).toEqual([false, true]);
	});

	it.each([undefined, 'ECONNRESET', 'EPIPE'])(
		'logs a response body that fails by itself, with code %s',
		async (code) => {
			const reports = watchReports();
			const failure = Object.assign(new Error('upstream failed'), { code });
			await using server = await serve(
				async () =>
					new Response(
						new ReadableStream({
							pull: (controller) => controller.error(failure),
						}),
					),
			);

			await server.open(http('GET'));
			await vi.waitFor(() => expect(server.requests).toHaveLength(1));

			expect(await reports.settled()).toEqual([[expect.any(String), failure]]);
		},
	);

	it('logs nothing for a response body that resets after the client left', async () => {
		const reports = watchReports();
		await using server = await serve(async ({ signal }) => {
			const upstream = new ReadableStream({
				start(controller) {
					controller.enqueue(new Uint8Array(1));
					signal.addEventListener('abort', () =>
						controller.error(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })),
					);
				},
			});
			return new Response(upstream);
		});
		const client = await server.open(http('GET'));
		await vi.waitFor(() => expect(client.received).toContain('200'));

		client.destroy();
		await server.closed();

		expect(await reports.settled()).toEqual([]);
	});

	it('logs nothing for a response body that fails because it follows the signal', async () => {
		const reports = watchReports();
		await using server = await serve(async ({ signal }) => {
			const upstream = new ReadableStream({
				start(controller) {
					controller.enqueue(new Uint8Array(1));
					signal.addEventListener('abort', () =>
						controller.error(new Error('upstream aborted', { cause: signal.reason })),
					);
				},
			});
			return new Response(upstream);
		});
		const client = await server.open(http('GET'));
		await vi.waitFor(() => expect(client.received).toContain('200'));

		client.destroy();
		await server.closed();

		expect(await reports.settled()).toEqual([]);
	});

	describe('a route handler with middleware', () => {
		async function run(handler: (context: ApiHandlerContext) => Promise<Response>) {
			const pipeline = new ApiRequestPipeline({
				getRenderContext: () => ({}) as RenderContext,
				getCacheService: () => null,
				renderPageFailure: async () => new Response(null, { status: 500 }),
			});
			const routes = compileApiRoutes([
				{ path: '/', method: 'GET', middleware: [async (_context, next) => next()], handler },
			]);
			const reports = watchReports();
			await using server = await serve(
				async (request) =>
					(await pipeline.tryHandle(
						request,
						routes,
						undefined,
						undefined,
						requestPathOf(request).segments,
					)) ?? new Response(null, { status: 404 }),
			);
			const client = await server.open(http('GET'));
			await vi.waitFor(() => expect(server.requests).toHaveLength(1));
			client.destroy();
			await server.closed();
			return await reports.settled();
		}

		it('reports nothing for work that stops with the signal', async () => {
			expect(
				await run(async ({ request }) => {
					await delay(60_000, undefined, { signal: request.signal });
					return new Response('late');
				}),
			).toEqual([]);
		});

		it('logs an error of the app that only happens after the client left', async () => {
			const failure = new Error('database down');

			expect(
				await run(async ({ request }) => {
					await new Promise((resolve) => request.signal.addEventListener('abort', resolve));
					throw failure;
				}),
			).toEqual([[expect.any(String), failure]]);
		});
	});
});

describe('a Page whose visitor leaves', () => {
	type Render = (props: TestBoundaryProps & { children?: string }) => string | Promise<string>;

	const identity = (id: string) => ({ id, file: FILE, integration: 'streaming' });

	function createPage(render: Render, options: Record<string, unknown>) {
		return eco.page({
			integration: 'streaming',
			identity: identity('page'),
			render,
			...options,
		} as unknown as Parameters<typeof eco.page>[0]) as unknown as EcoPageComponent<unknown>;
	}

	/** Serves one Page over a real connection, through the matcher and the page cache a server uses. */
	async function servePage(Page: EcoPageComponent<unknown>, defaultCacheStrategy: 'static' | 'dynamic' = 'static') {
		const app = createStreamingApp();
		app.appConfig.cache = { defaultStrategy: defaultCacheStrategy };
		const renderer = app.renderer();
		const pageModule = { default: Page as unknown as EcoComponent };
		const matcher = new FileSystemResponseMatcher({
			appConfig: app.appConfig as EcoPagesAppConfig,
			assetPrefix: '/dist',
			router: { origin: 'http://localhost' } as RouteRegistry,
			routeRendererFactory: {
				getPageRenderer: () => ({
					execute: renderer.execute.bind(renderer),
					loadPageModule: async () => pageModule,
				}),
			} as unknown as StaticGenerationRendererResolver,
			fileSystemResponseFactory: new FileSystemServerResponseFactory(),
			cacheService: new PageCacheService({ store: new MemoryCacheStore(), enabled: true }),
			defaultCacheStrategy,
		});
		const pipeline = new ApiRequestPipeline({
			getRenderContext: () => ({}) as RenderContext,
			getCacheService: () => null,
			renderPageFailure: async () => new Response(null, { status: 500 }),
		});
		const match = {
			requestedPathname: '/report',
			params: {},
			query: {},
			templateRoute: { filePath: FILE, role: 'page', pathname: '/report' },
		} as unknown as RouteMatch;
		return await serve((request) =>
			matcher
				.handleMatch(match, request)
				.catch((error: unknown) => pipeline.handleError(error, { request, serverInstance: undefined })),
		);
	}

	/** Content that waits for a query, which ends early with the signal its render gives it. */
	function slowContent() {
		const started = Promise.withResolvers<AbortSignal | undefined>();
		const query = Promise.withResolvers<string>();
		const load = (signal: AbortSignal | undefined) => {
			started.resolve(signal);
			const aborted = new Promise<never>((_resolve, reject) => {
				signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
			return Promise.race([query.promise, aborted]);
		};
		return { load, started: started.promise, finish: query.resolve };
	}

	it('stops a streamed Page whose Layout is still rendering, and logs nothing', async () => {
		const reports = watchReports();
		const { load, started } = slowContent();
		const Layout = eco.layout({
			integration: 'streaming',
			identity: identity('layout'),
			render: (async ({ children, signal }: Parameters<Render>[0]) =>
				`<nav>${await load(signal)}</nav>${children}`) as never,
		} as unknown as Parameters<typeof eco.layout>[0]);
		await using server = await servePage(
			createPage(() => 'page', { cache: 'dynamic', stream: true, layout: Layout }),
		);
		const client = await server.open(http('GET', '/report'));
		const signal = await started;
		expect(client.received).toBe('');

		client.destroy();
		await server.closed();

		expect(signal?.reason).toBeInstanceOf(ClientDisconnectedError);
		expect(await reports.settled()).toEqual([]);
	});

	it.each([
		['a Dynamic Page', { cache: 'dynamic' }, 'static'],
		['a Page the default Cache Strategy makes per request', {}, 'dynamic'],
	] as const)('stops %s that does not stream', async (_kind, options, defaultStrategy) => {
		const reports = watchReports();
		const { load, started } = slowContent();
		await using server = await servePage(
			createPage(({ boundary }) => boundary(load), options),
			defaultStrategy,
		);
		const client = await server.open(http('GET', '/report'));
		const signal = await started;

		client.destroy();
		await server.closed();

		expect(signal?.reason).toBeInstanceOf(ClientDisconnectedError);
		expect(await reports.settled()).toEqual([]);
	});

	it('finishes and caches a revalidating Page, also for a visitor who waits for the same render', async () => {
		const reports = watchReports();
		const { load, started, finish } = slowContent();
		const render = vi.fn<Render>(({ boundary }) => boundary(load));
		await using server = await servePage(createPage(render, { cache: { revalidate: 60 } }));
		const leaving = await server.open(http('GET', '/report'));
		const signal = await started;
		const waiting = await server.open(http('GET', '/report'));
		await vi.waitFor(() => expect(server.requests).toHaveLength(2));

		leaving.destroy();
		await vi.waitFor(() => expect(server.requests[0]!.signal.aborted).toBe(true));
		finish('the report');

		await vi.waitFor(() => expect(waiting.received).toContain('the report'));
		const later = await server.open(http('GET', '/report'));
		await vi.waitFor(() => expect(later.received).toMatch(/X-Cache: HIT[^]*the report/i));
		expect(render).toHaveBeenCalledOnce();
		expect(signal?.aborted).toBe(false);
		expect(await reports.settled()).toEqual([]);
	});
});

describe('request.signal on Bun', () => {
	const isBunInstalled = spawnSync('bun', ['--version']).status === 0;
	const moduleUrl = (file: string) => JSON.stringify(new URL(file, import.meta.url).href);

	it.skipIf(!isBunInstalled)(
		'aborts for an unfinished response only, and logs an upstream reset but no disconnect',
		() => {
			const script = `
				import { connect } from 'node:net';
				import { NodeRuntimeHost } from ${moduleUrl('./runtime-host.ts')};
				import { NodeHttpRequestBridge } from ${moduleUrl('./http-request-bridge.ts')};
				import { appLogger } from ${moduleUrl('../../global/app-logger.ts')};

				const logged = [];
				appLogger.error = (_message, error) => logged.push(error.message);
				const signals = {};
				const reset = () => Object.assign(new Error('upstream reset'), { code: 'ECONNRESET' });
				const answers = {
					'/done': () => new Response('done'),
					'/slow': () => new Promise(() => {}),
					'/stream': () => new Response(new ReadableStream({ start: (body) => body.enqueue(new Uint8Array(1)) })),
					'/reset': () => new Response(new ReadableStream({ pull: (body) => body.error(reset()) })),
				};
				const host = new NodeRuntimeHost(new NodeHttpRequestBridge());
				const server = await host.start({
					hostname: '127.0.0.1',
					port: 0,
					hostPolicy: { allows: () => true },
					handleRequest: async (request) => {
						const { pathname, search } = new URL(request.url);
						signals[pathname + search] = request.signal;
						return answers[pathname]();
					},
				});
				const until = async (isTrue) => {
					while (!isTrue()) await new Promise((resolve) => setTimeout(resolve, 5));
				};
				const open = () => {
					const client = connect(server.address().port, '127.0.0.1');
					client.received = '';
					client.on('data', (chunk) => (client.received += chunk));
					client.on('error', () => {});
					client.get = (url) => client.write('GET ' + url + ' HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n');
					return client;
				};
				const leave = async (client) => {
					client.destroy();
					await new Promise((resolve) => setTimeout(resolve, 50));
				};

				const answered = open();
				answered.get('/done');
				await until(() => answered.received.includes('done'));
				await leave(answered);

				const kept = open();
				kept.get('/done?kept');
				await until(() => kept.received.includes('done'));
				kept.get('/slow');
				await until(() => signals['/slow']);
				await leave(kept);

				const streaming = open();
				streaming.get('/stream');
				await until(() => streaming.received.includes('200'));
				await leave(streaming);

				const failing = open();
				failing.get('/reset');
				await until(() => logged.length > 0);

				const reasons = Object.entries(signals)
					.filter(([url]) => url !== '/reset')
					.map(([url, signal]) => [url, signal.reason?.name ?? null]);
				console.log(JSON.stringify({ reasons: Object.fromEntries(reasons), logged }));
				process.exit(0);
			`;

			const result = spawnSync('bun', ['--eval', script], { encoding: 'utf8', timeout: 10_000 });

			expect(JSON.parse(result.stdout.trim() || JSON.stringify(result.stderr))).toEqual({
				reasons: {
					'/done': null,
					'/done?kept': null,
					'/slow': 'ClientDisconnectedError',
					'/stream': 'ClientDisconnectedError',
				},
				logged: ['upstream reset'],
			});
		},
		15_000,
	);
});
