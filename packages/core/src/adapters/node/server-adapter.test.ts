import fs from 'node:fs';
import type { ConnectingPage } from '../../types/contracts.ts';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import type { AppRuntime } from '../../config/assembly/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { AppModuleLoader } from '../../build/server/app-module-loader.service.ts';
import { DevServerGraph } from '../../build/server/dev-server-graph.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { ProjectWatcher } from '../../watchers/project-watcher.ts';
import type { NodeServerAdapterParams } from './server-adapter.ts';
import { NodeServerAdapter } from './server-adapter.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';
import { NodeRuntimeHost } from './runtime-host.ts';
import { Processor } from '../../plugins/processor.ts';
import { HtmlPagesPlugin } from '../../html-pages/html-pages.plugin.ts';
import { ServerRouteHandler } from '../shared/runtime/server-route-handler.ts';
import { ServerRequestPipeline } from '../shared/runtime/server-request-pipeline.ts';
import { createBuildHost, type ServerStaticBuilder } from '../shared/runtime/server-static-builder.ts';
import { createDevHost } from '../../dev.ts';
import { appLogger } from '../../global/app-logger.ts';
import { RouteRendererFactory } from '../../route-renderer/route-renderer.ts';

const upgrades = vi.hoisted(() => ({ attach: vi.fn() }));
const devBridge = vi.hoisted(() => ({ reload: vi.fn() }));
const assetLedgerRestore = vi.hoisted(() => ({ run: vi.fn() }));
const constructed = vi.hoisted(() => ({ names: [] as string[] }));

vi.mock('../../static-site-generator/static-site-generator.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../static-site-generator/static-site-generator.ts')>();
	return {
		...actual,
		StaticSiteGenerator: class extends actual.StaticSiteGenerator {
			constructor(...args: ConstructorParameters<typeof actual.StaticSiteGenerator>) {
				super(...args);
				constructed.names.push('StaticSiteGenerator');
			}
		},
	};
});

vi.mock('../shared/runtime/server-static-builder.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../shared/runtime/server-static-builder.ts')>();
	return {
		...actual,
		ServerStaticBuilder: class extends actual.ServerStaticBuilder {
			constructor(...args: ConstructorParameters<typeof actual.ServerStaticBuilder>) {
				super(...args);
				constructed.names.push('ServerStaticBuilder');
			}
		},
	};
});

vi.mock('../shared/ws/node-http-websocket-upgrades.ts', () => ({
	attachNodeHttpWebSocketUpgrades: upgrades.attach,
}));

vi.mock('../shared/runtime/restore-production-browser-build.ts', () => ({
	restoreProductionBrowserBuild: assetLedgerRestore.run,
}));

const completeDist = vi.hoisted(() => ({ assert: vi.fn(), requireModules: vi.fn() }));

vi.mock('../../build/production-dist-complete.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../build/production-dist-complete.ts')>();
	completeDist.assert.mockImplementation(actual.assertProductionDistComplete);
	return { ...actual, assertProductionDistComplete: completeDist.assert };
});

vi.mock('../../build/server/server-modules-manifest.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../build/server/server-modules-manifest.ts')>();
	completeDist.requireModules.mockImplementation(actual.requireProductionServerModules);
	return { ...actual, requireProductionServerModules: completeDist.requireModules };
});

const devRuntime = vi.hoisted(() => ({
	websocketServer: {
		clients: new Set(),
		close: (callback?: (error?: Error) => void) => callback?.(),
		once: () => undefined,
		handleUpgrade: (_req: unknown, _socket: unknown, _head: unknown, connected: (ws: unknown) => void) =>
			connected(devRuntime.socket),
	},
	socket: { on: () => undefined, send: () => undefined },
	bridge: {
		subscribe: (_ws: unknown) => undefined,
		unsubscribe: (_ws: unknown) => undefined,
		destroy: () => undefined,
	},
	hmrManager: {
		setEnabled: () => undefined,
		ensureRuntimeReady: async () => undefined,
		greetClient: (_ws: unknown, _page: ConnectingPage) => undefined,
		isEnabled: () => true,
		stop: () => undefined,
		warmupBrowserGraph: async () => undefined,
		invalidateCompiledModules: () => undefined,
		markFilesChanged: () => undefined,
		broadcast: () => undefined,
		get clientBridge() {
			return { reload: devBridge.reload };
		},
	},
}));

vi.mock('npm-ws', () => ({
	WebSocketServer: class {
		constructor() {
			return devRuntime.websocketServer;
		}
	},
}));

vi.mock('./node-client-bridge.ts', () => ({
	NodeClientBridge: class {
		constructor() {
			return { ...devRuntime.bridge, reload: devBridge.reload };
		}
	},
}));

vi.mock('../shared/hmr/hmr-manager.ts', () => ({
	HmrManager: class {
		constructor() {
			return devRuntime.hmrManager;
		}
	},
}));

class TestNodeServerAdapter extends NodeServerAdapter {
	private skipInitializationForTest = false;

	public setReadyForTest(): void {
		this.skipInitializationForTest = true;
	}

	public override initialize(): Promise<void> {
		return this.skipInitializationForTest ? Promise.resolve() : super.initialize();
	}
}

function makeNodeServerAdapter(
	options?: Partial<NodeServerAdapterParams>,
	runtimeHost = new NodeRuntimeHost(new NodeHttpRequestBridge()),
) {
	const appConfig =
		options?.appConfig ??
		({
			rootDir: '/tmp/app',
			basePath: '',
			distDir: '.ecopages',
			absolutePaths: { srcDir: '/tmp/app/src', distDir: '/tmp/app/.ecopages/client' },
			integrations: [],
		} as unknown as EcoPagesAppConfig);
	const runtime =
		options?.runtime ??
		appConfig.appRuntime ??
		({
			origin: 'http://localhost:3000',
			build: { hmr: null },
			moduleLoader: new AppModuleLoader(appConfig),
		} as unknown as AppRuntime);
	appConfig.appRuntime ??= runtime;

	return new TestNodeServerAdapter({
		appConfig,
		serveOptions: {},
		options: { watch: true },
		runtimeHost,
		host: { ...createBuildHost(), ...createDevHost() },
		...options,
		runtime,
	});
}

async function requestApiAndPageWithBuildScopeCapture(watch: boolean) {
	const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-request-build-scope-')));
	onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
	fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
	const appConfig = await finalizeEcoPagesConfig({ rootDir });
	const runtime = requireAppRuntime(appConfig);
	const withRequestScope = vi.spyOn(runtime.build!.buildQueue, 'withRequestScope');
	const handleResponse = vi
		.spyOn(ServerRouteHandler.prototype, 'handleResponse')
		.mockImplementation(async () => new Response('page'));
	onTestFinished(() => handleResponse.mockRestore());
	const adapter = makeNodeServerAdapter({
		appConfig,
		options: { watch },
		apiHandlers: [
			{
				path: '/api/health',
				method: 'GET',
				handler: () => new Response('ok'),
			},
		],
	});

	try {
		const api = await adapter.handleRequest(new Request('http://localhost:3000/api/health'));
		const page = await adapter.handleRequest(new Request('http://localhost:3000/'));
		expect(api.status).toBe(200);
		expect(await api.text()).toBe('ok');
		expect(page.status).toBe(200);
		expect(await page.text()).toBe('page');
		return { withRequestScope };
	} finally {
		await adapter.dispose();
	}
}

function setTreeMode(root: string, directoryMode: number, fileMode: number): void {
	for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
		const fullPath = path.join(root, entry.name);
		if (entry.isDirectory()) {
			setTreeMode(fullPath, directoryMode, fileMode);
		} else {
			fs.chmodSync(fullPath, fileMode);
		}
	}
	fs.chmodSync(root, directoryMode);
}

describe('NodeServerAdapter', () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	it('hands the trustProxy option of the config to the server options', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-trust-proxy-')));
		const trusting = makeNodeServerAdapter({
			appConfig: await finalizeEcoPagesConfig({ rootDir, trustProxy: true }),
			options: { watch: false },
		});
		const defaulting = makeNodeServerAdapter({
			appConfig: await finalizeEcoPagesConfig({ rootDir }),
			options: { watch: false },
		});

		expect(trusting.getServerOptions().trustProxy).toBe(true);
		expect(defaulting.getServerOptions().trustProxy).toBeUndefined();
	});

	it('adds configured headers to matching responses and keeps the handler headers', async () => {
		const appConfig = await finalizeEcoPagesConfig({
			rootDir: path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-response-headers-'))),
			headers: [{ source: '/api/*', headers: { 'Access-Control-Allow-Origin': '*', 'X-Own': 'config' } }],
		});
		const adapter = makeNodeServerAdapter({
			appConfig,
			options: { watch: false },
			apiHandlers: [
				{
					path: '/api/health',
					method: 'GET',
					handler: () => new Response('ok', { headers: { 'X-Own': 'handler', 'X-Keep': '1' } }),
				},
			],
		});
		adapter.setReadyForTest();

		const api = await adapter.handleRequest(new Request('http://localhost:3000/api/health'));
		const other = await adapter.handleRequest(new Request('http://localhost:3000/other'));

		expect(api.headers.get('Access-Control-Allow-Origin')).toBe('*');
		expect(api.headers.get('X-Own')).toBe('config');
		expect(api.headers.get('X-Keep')).toBe('1');
		expect(other.headers.has('Access-Control-Allow-Origin')).toBe(false);
	});

	it('serves the routes of an Integration through the pipeline of the app, whose route wins a tie', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-integration-routes-')));
		onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
		const appConfig = await finalizeEcoPagesConfig({ rootDir });
		const answers = vi.fn((name: string) => new Response(name));
		appConfig.integrations[0]!.serveIntegration.routes = ({ appConfig: given }) => {
			expect(given).toBe(appConfig);
			return ['/shared', '/own'].map((route) => ({
				path: route,
				method: 'POST',
				handler: () => answers('integration'),
			}));
		};
		const adapter = makeNodeServerAdapter({
			appConfig,
			options: { watch: false },
			apiHandlers: [{ path: '/shared', method: 'POST', handler: () => answers('app') }],
		});
		adapter.setReadyForTest();
		const post = (route: string, site: string) =>
			adapter.handleRequest(
				new Request(`http://localhost:3000${route}`, { method: 'POST', headers: { 'Sec-Fetch-Site': site } }),
			);

		expect(await (await post('/shared', 'same-origin')).text()).toBe('app');
		expect(await (await post('/own', 'same-origin')).text()).toBe('integration');
		expect((await post('/own', 'cross-site')).status).toBe(403);
		expect(answers).toHaveBeenCalledTimes(2);
	});

	it('refuses, when it is created, an Integration route without a path and one two Integrations share', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-integration-paths-')));
		onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
		const appConfig = await finalizeEcoPagesConfig({ rootDir });
		const integration = appConfig.integrations[0]!;
		const serveRoute = (route: string) => {
			integration.serveIntegration.routes = () => [
				{ path: route, method: 'POST', handler: () => new Response('own') },
			];
		};
		const create = () => makeNodeServerAdapter({ appConfig, options: { watch: false } });

		serveRoute('');
		expect(create).toThrow(`Invalid route path for POST in the "${integration.name}" Integration`);
		serveRoute('/own/:id');
		expect(create).not.toThrow();
		appConfig.integrations.push(integration);
		expect(create).toThrow('answer the same requests. Give one of them another path.');
	});

	it('sets an Integration up before its route runs, also when no render did', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-integration-ready-')));
		onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
		const appConfig = await finalizeEcoPagesConfig({ rootDir });
		const integration = appConfig.integrations[0]!;
		const events: string[] = [];
		vi.spyOn(integration, 'setup').mockImplementation(async () => {
			await Promise.resolve();
			events.push('setup');
		});
		vi.spyOn(integration, 'refreshResolvedIntegrationDependencies').mockResolvedValue(undefined);
		integration.serveIntegration.routes = () => {
			events.push('routes');
			return [
				{
					path: '/own',
					method: 'GET',
					middleware: [
						(_context, next) => {
							events.push('middleware');
							return next();
						},
					],
					handler: () => {
						events.push('handler');
						return new Response('own');
					},
				},
			];
		};
		const adapter = makeNodeServerAdapter({ appConfig, options: { watch: false } });
		adapter.setReadyForTest();
		const get = () => adapter.handleRequest(new Request('http://localhost:3000/own'));

		expect(await (await get()).text()).toBe('own');
		expect(events).toEqual(['routes', 'setup', 'middleware', 'handler']);
		await get();
		expect(events.filter((event) => event === 'setup')).toHaveLength(1);
	});

	it('returns 499 for an error the abort of the request caused', async () => {
		const adapter = makeNodeServerAdapter({ options: { watch: false } });
		adapter.setReadyForTest();
		const signal = AbortSignal.abort();
		vi.spyOn(ServerRequestPipeline.prototype, 'handleSharedRequest').mockRejectedValue(signal.reason);

		const response = await adapter.handleRequest(new Request('http://localhost:3000/upload', { signal }));

		expect(response.status).toBe(499);
	});

	it('routes errors that escape the request pipeline through app.onError', async () => {
		const errorHandler = vi.fn(async () => new Response('handled', { status: 418 }));
		const adapter = makeNodeServerAdapter({ options: { watch: false }, errorHandler });
		adapter.setReadyForTest();
		vi.spyOn(ServerRequestPipeline.prototype, 'handleSharedRequest').mockRejectedValue(new Error('boom'));

		const response = await adapter.handleRequest(new Request('http://localhost:3000/page'));

		expect(response.status).toBe(418);
		expect(errorHandler).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }), expect.anything());
	});

	it('answers escaped errors with 500 when no onError handler is registered', async () => {
		const adapter = makeNodeServerAdapter({ options: { watch: false } });
		adapter.setReadyForTest();
		vi.spyOn(ServerRequestPipeline.prototype, 'handleSharedRequest').mockRejectedValue(new Error('boom'));

		const response = await adapter.handleRequest(new Request('http://localhost:3000/page'));

		expect(response.status).toBe(500);
	});

	it('builds static pages without an ephemeral build server', async () => {
		const staticBuilderBuild = vi.fn().mockResolvedValue(undefined);
		const adapter = makeNodeServerAdapter({ options: { watch: false } });
		adapter.setReadyForTest();
		(adapter as unknown as { staticBuilder: { build: typeof staticBuilderBuild } }).staticBuilder = {
			build: staticBuilderBuild,
		};

		await adapter.buildStatic({ force: true, keepGoing: true });

		expect(staticBuilderBuild).toHaveBeenCalledWith(
			expect.objectContaining({ baseUrl: 'http://localhost:3000', force: true, keepGoing: true }),
			expect.any(Object),
		);
	});

	it('serves preview output through the runtime host', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-runtime-preview-')));
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(appConfig.absolutePaths.distDir, { recursive: true });
		fs.writeFileSync(path.join(appConfig.absolutePaths.distDir, 'about.html'), '<h1>About</h1>');
		const adapter = makeNodeServerAdapter({
			appConfig,
			serveOptions: { hostname: '127.0.0.1', port: 0 },
			options: { watch: false },
		});

		try {
			const previewOrigin = await adapter.servePreviewOnly();
			if (!previewOrigin) throw new Error('Expected a preview origin');
			const response = await fetch(`${previewOrigin}/about`);

			expect(response.status).toBe(200);
			expect(await response.text()).toBe('<h1>About</h1>');
		} finally {
			await adapter.dispose();
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	describe('what preview cannot serve', () => {
		/** A preview under `/repo` of an app with an exported `about.html` and one route of each kind. */
		async function startPreview({ serverBundle = true } = {}) {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-preview-refusal-')));
			const appConfig = await finalizeEcoPagesConfig({ rootDir, basePath: '/repo', integrations: [] });
			appConfig.templatesExt.push('.tsx');
			const { distDir, pagesDir } = appConfig.absolutePaths;
			fs.mkdirSync(distDir, { recursive: true });
			fs.writeFileSync(path.join(distDir, 'about.html'), '<h1>About</h1>');
			if (serverBundle) {
				const serverDir = path.join(distDir, '..', 'server');
				fs.mkdirSync(serverDir, { recursive: true });
				fs.writeFileSync(path.join(serverDir, 'app.mjs'), '');
				fs.writeFileSync(path.join(serverDir, 'manifest.json'), JSON.stringify({ serverEntry: 'app.mjs' }));
			}
			fs.mkdirSync(path.join(pagesDir, 'posts'), { recursive: true });
			fs.writeFileSync(path.join(pagesDir, 'health.api.ts'), '');
			fs.writeFileSync(path.join(pagesDir, 'posts', '[slug].tsx'), '');
			const getPageRenderer = vi.spyOn(RouteRendererFactory.prototype, 'getPageRenderer');
			const viewLoader = vi.fn();
			const warn = vi.spyOn(appLogger, 'warn');
			const adapter = makeNodeServerAdapter({
				appConfig,
				serveOptions: { hostname: '127.0.0.1', port: 0 },
				options: { watch: false },
				apiHandlers: [{ method: 'GET', path: '/api/hello', handler: () => new Response('hello') }],
				staticRoutes: [{ path: '/view', loader: viewLoader }],
			});
			onTestFinished(async () => {
				getPageRenderer.mockRestore();
				warn.mockRestore();
				await adapter.dispose();
				fs.rmSync(rootDir, { recursive: true, force: true });
			});
			const origin = await adapter.servePreviewOnly();
			return {
				getPageRenderer,
				viewLoader,
				request: async (pathname: string, method = 'GET') =>
					(await fetch(`${origin}${pathname}`, { method })).status,
				messages: () =>
					warn.mock.calls.map(([message]) => String(message)).filter((m) => m.includes('ecopages start')),
			};
		}

		it('says nothing for a served file or a path no route matches', async () => {
			const { request, messages } = await startPreview();

			expect(await request('/repo/about')).toBe(200);
			expect(await request('/repo/missing.png')).toBe(404);
			expect(await request('/repo/missing')).toBe(404);
			expect(messages()).toEqual([]);
		});

		it('says nothing when the build wrote no server bundle, which ecopages start refuses', async () => {
			const { request, messages } = await startPreview({ serverBundle: false });

			expect(await request('/repo/posts/mistyped')).toBe(404);
			expect(await request('/repo/posts/mistyped', 'POST')).toBe(405);
			expect(messages()).toEqual([]);
		});

		it.each([
			{ kind: 'a method preview refuses', method: 'POST', pathname: '/repo/_eco/server/rename', status: 405 },
			{ kind: 'an app handler', method: 'GET', pathname: '/repo/api/hello', status: 404 },
			{ kind: 'an endpoint file', method: 'GET', pathname: '/repo/health', status: 404 },
			{ kind: 'a Page', method: 'GET', pathname: '/repo/posts/unlisted', status: 404 },
			{ kind: 'an app.static() view', method: 'GET', pathname: '/repo/view', status: 404 },
		])('names the public path for $kind, once, loading no module', async ({ method, pathname, status }) => {
			const { request, messages, getPageRenderer, viewLoader } = await startPreview();

			expect(await request('/repo/about')).toBe(200);
			expect(messages()).toEqual([]);
			expect(await request(pathname, method)).toBe(status);
			expect(await request('/repo/api/hello', 'POST')).toBe(405);
			expect(messages()).toHaveLength(1);
			expect(messages()[0]).toContain(`${method} ${pathname} with ${status}`);
			expect(getPageRenderer).not.toHaveBeenCalled();
			expect(viewLoader).not.toHaveBeenCalled();
		});
	});

	it('previewing a finished build leaves it untouched', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-serve-only-untouched-')));
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const distDir = appConfig.absolutePaths.distDir;
		const publicDir = appConfig.absolutePaths.publicDir;
		const builtRobots = 'User-agent: *\nDisallow:';
		fs.mkdirSync(distDir, { recursive: true });
		fs.mkdirSync(publicDir, { recursive: true });
		fs.writeFileSync(path.join(distDir, 'robots.txt'), builtRobots);
		fs.writeFileSync(path.join(distDir, 'about.html'), '<h1>About</h1>');
		fs.writeFileSync(path.join(publicDir, 'robots.txt'), 'User-agent: *\nAllow: /');
		fs.writeFileSync(path.join(publicDir, 'extra.txt'), 'after-build');
		const adapter = makeNodeServerAdapter({
			appConfig,
			serveOptions: { hostname: '127.0.0.1', port: 0 },
			options: { watch: false },
			runtimeAssetSetup: 'none',
		});

		try {
			const previewOrigin = await adapter.servePreviewOnly();
			if (!previewOrigin) throw new Error('Expected a preview origin');
			const robots = await fetch(`${previewOrigin}/robots.txt`);
			const about = await fetch(`${previewOrigin}/about`);

			expect(fs.readFileSync(path.join(distDir, 'robots.txt'), 'utf8')).toBe(builtRobots);
			expect(fs.existsSync(path.join(distDir, 'extra.txt'))).toBe(false);
			expect(robots.status).toBe(200);
			expect(await robots.text()).toBe(builtRobots);
			expect(about.status).toBe(200);
			expect(await about.text()).toBe('<h1>About</h1>');
		} finally {
			await adapter.dispose();
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('serves a page from a read-only dist in serve-only preview', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-serve-only-readonly-')));
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const distDir = appConfig.absolutePaths.distDir;
		fs.mkdirSync(distDir, { recursive: true });
		fs.mkdirSync(appConfig.absolutePaths.publicDir, { recursive: true });
		fs.writeFileSync(path.join(distDir, 'about.html'), '<h1>About</h1>');
		fs.writeFileSync(path.join(appConfig.absolutePaths.publicDir, 'robots.txt'), 'User-agent: *\nAllow: /');
		setTreeMode(distDir, 0o555, 0o444);
		const adapter = makeNodeServerAdapter({
			appConfig,
			serveOptions: { hostname: '127.0.0.1', port: 0 },
			options: { watch: false },
			runtimeAssetSetup: 'none',
		});

		try {
			const previewOrigin = await adapter.servePreviewOnly();
			if (!previewOrigin) throw new Error('Expected a preview origin');
			const response = await fetch(`${previewOrigin}/about`);

			expect(response.status).toBe(200);
			expect(await response.text()).toBe('<h1>About</h1>');
		} finally {
			setTreeMode(distDir, 0o755, 0o644);
			await adapter.dispose();
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('does not restart a preview after disposal begins during replacement shutdown', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-preview-stop-race-')));
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(appConfig.absolutePaths.distDir, { recursive: true });
		const runtimeHost = new NodeRuntimeHost(new NodeHttpRequestBridge());
		const adapter = makeNodeServerAdapter(
			{
				appConfig,
				serveOptions: { hostname: '127.0.0.1', port: 0 },
				options: { watch: false },
			},
			runtimeHost,
		);
		let releaseStop!: () => void;
		const stopGate = new Promise<void>((resolve) => {
			releaseStop = resolve;
		});
		let stopCalls = 0;
		let replacement: Promise<string | undefined> | undefined;
		let disposal: Promise<void> | undefined;

		try {
			const previewOrigin = await adapter.servePreviewOnly();
			expect(previewOrigin).toBeDefined();
			const stopServer = runtimeHost.stop.bind(runtimeHost);
			const stop = vi.spyOn(runtimeHost, 'stop').mockImplementation(async (server, options) => {
				stopCalls += 1;
				if (stopCalls === 1) await stopGate;
				await stopServer(server, options);
			});
			const start = vi.spyOn(runtimeHost, 'start');

			replacement = adapter.servePreviewOnly();
			await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1), { interval: 1, timeout: 100 });
			disposal = adapter.dispose();
			releaseStop();

			await expect(replacement).rejects.toThrow('adapter disposal has begun');
			await disposal;
			expect(stop).toHaveBeenCalledTimes(1);
			expect(start).not.toHaveBeenCalled();
		} finally {
			releaseStop();
			await Promise.allSettled([...(replacement ? [replacement] : []), ...(disposal ? [disposal] : [])]);
			await adapter.dispose();
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('stops a preview whose replacement finishes binding after disposal begins', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-preview-start-race-')));
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(appConfig.absolutePaths.distDir, { recursive: true });
		const runtimeHost = new NodeRuntimeHost(new NodeHttpRequestBridge());
		const adapter = makeNodeServerAdapter(
			{
				appConfig,
				serveOptions: { hostname: '127.0.0.1', port: 0 },
				options: { watch: false },
			},
			runtimeHost,
		);
		let releaseStart!: () => void;
		const startGate = new Promise<void>((resolve) => {
			releaseStart = resolve;
		});
		let replacement: Promise<string | undefined> | undefined;
		let disposal: Promise<void> | undefined;

		try {
			expect(await adapter.servePreviewOnly()).toBeDefined();
			const startServer = runtimeHost.start.bind(runtimeHost);
			const start = vi.spyOn(runtimeHost, 'start').mockImplementation(async (options) => {
				await startGate;
				return startServer(options);
			});
			const stopServer = runtimeHost.stop.bind(runtimeHost);
			const stop = vi.spyOn(runtimeHost, 'stop').mockImplementation(async (server, options) => {
				await stopServer(server, options);
			});

			replacement = adapter.servePreviewOnly();
			await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1), { interval: 1, timeout: 100 });
			disposal = adapter.dispose();
			releaseStart();

			await expect(replacement).rejects.toThrow('adapter disposal has begun');
			await disposal;
			expect(stop).toHaveBeenCalledTimes(2);
		} finally {
			releaseStart();
			await Promise.allSettled([...(replacement ? [replacement] : []), ...(disposal ? [disposal] : [])]);
			await adapter.dispose();
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('retries preview shutdown after a failed close through the public preview path', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-preview-stop-retry-')));
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(appConfig.absolutePaths.distDir, { recursive: true });
		fs.writeFileSync(path.join(appConfig.absolutePaths.distDir, 'about.html'), '<h1>About</h1>');
		const runtimeHost = new NodeRuntimeHost(new NodeHttpRequestBridge());
		const adapter = makeNodeServerAdapter(
			{
				appConfig,
				serveOptions: { hostname: '127.0.0.1', port: 0 },
				options: { watch: false },
			},
			runtimeHost,
		);

		try {
			expect(await adapter.servePreviewOnly()).toBeDefined();
			const stopServer = runtimeHost.stop.bind(runtimeHost);
			const stop = vi
				.spyOn(runtimeHost, 'stop')
				.mockRejectedValueOnce(new Error('close failed'))
				.mockImplementation(async (server, options) => await stopServer(server, options));

			await expect(adapter.servePreviewOnly()).rejects.toThrow('close failed');
			expect(stop).toHaveBeenCalledTimes(1);

			const retriedOrigin = await adapter.servePreviewOnly();
			expect(retriedOrigin).toBeDefined();
			expect(stop).toHaveBeenCalledTimes(2);
			const response = await fetch(`${retriedOrigin}/about`);
			expect(response.status).toBe(200);
			expect(await response.text()).toBe('<h1>About</h1>');
		} finally {
			await adapter.dispose();
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	describe('runtime asset setup', () => {
		async function initializeWith(runtimeAssetSetup: 'start' | 'export' | 'none') {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-runtime-asset-setup-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			const events: string[] = [];
			const processor = new (class extends Processor {
				override async setup(): Promise<void> {
					events.push('processor setup');
					fs.writeFileSync(path.join(appConfig.absolutePaths.distDir, 'generated.txt'), 'generated');
				}
			})({ name: 'generating-processor' });
			const appConfig = await finalizeEcoPagesConfig({ rootDir, processors: [processor] });
			fs.mkdirSync(appConfig.absolutePaths.publicDir, { recursive: true });
			const publicAsset = path.join(appConfig.absolutePaths.publicDir, 'logo.svg');
			fs.writeFileSync(publicAsset, '<svg />');
			fs.mkdirSync(appConfig.absolutePaths.distDir, { recursive: true });
			fs.writeFileSync(path.join(appConfig.absolutePaths.distDir, 'stale.txt'), 'stale');
			const adapter = makeNodeServerAdapter({ appConfig, options: { watch: false }, runtimeAssetSetup });
			const copyFile = vi.spyOn(fileSystem, 'copyFile');
			vi.spyOn(ServerRequestPipeline.prototype, 'initializeRouteHandling').mockImplementation(async () => {
				events.push('routes read');
			});

			await adapter.initialize();

			return { events, rootDir, copyFile, publicAsset };
		}

		it('refuses production start when dist/ is incomplete, without writing into dist/', async () => {
			vi.stubEnv('NODE_ENV', 'production');
			onTestFinished(() => {
				vi.unstubAllEnvs();
			});
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-incomplete-dist-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			fs.mkdirSync(path.join(rootDir, 'src', 'public'), { recursive: true });
			fs.writeFileSync(path.join(rootDir, 'src', 'public', 'logo.svg'), '<svg />');
			const appConfig = await finalizeEcoPagesConfig({ rootDir });
			const adapter = makeNodeServerAdapter({
				appConfig,
				options: { watch: false },
				requireCompleteDist: true,
			});

			await expect(adapter.initialize()).rejects.toThrow(/production bundle manifest .* is missing/);
			await adapter.dispose();
			expect(fs.existsSync(path.join(rootDir, 'dist'))).toBe(false);
		});

		it.each(['start', 'export'] as const)(
			'sets Processors up before the routes are read in %s mode',
			async (mode) => {
				const { events } = await initializeWith(mode);

				expect(events).toEqual(['processor setup', 'routes read']);
			},
		);

		it('copies the public directory in start mode', async () => {
			const { rootDir } = await initializeWith('start');

			expect(fs.readFileSync(path.join(rootDir, 'dist', 'client', 'logo.svg'), 'utf8')).toBe('<svg />');
		});

		it('copies the public directory once when export preparation clears dist', async () => {
			const { rootDir, copyFile, publicAsset } = await initializeWith('export');
			const publicAssetCopies = copyFile.mock.calls.filter(([source]) => source === publicAsset);

			expect(publicAssetCopies).toHaveLength(1);
			expect(fs.readFileSync(path.join(rootDir, 'dist', 'client', 'logo.svg'), 'utf8')).toBe('<svg />');
			expect(fs.existsSync(path.join(rootDir, 'dist', 'client', 'assets'))).toBe(true);
		});

		it('sets Integrations up and resolves their global scripts once before non-watch network requests are released', async () => {
			const rootDir = path.fromNative(
				fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-runtime-integration-setup-')),
			);
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			const events: string[] = [];
			const integration = new HtmlPagesPlugin();
			vi.spyOn(integration, 'setup').mockImplementation(async () => {
				events.push('integration setup');
			});
			vi.spyOn(integration, 'refreshResolvedIntegrationDependencies').mockImplementation(async () => {
				events.push('global scripts resolved');
			});
			const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [integration] });
			const adapter = makeNodeServerAdapter({ appConfig, options: { watch: false } });
			vi.spyOn(ServerRequestPipeline.prototype, 'initializeRouteHandling').mockImplementation(async () => {
				events.push('routes read');
			});

			await adapter.initialize();
			expect(events).toEqual(['routes read']);

			await adapter.completeInitialization({} as import('node:http').Server);

			expect(events).toEqual(['routes read', 'integration setup', 'global scripts resolved']);
		});

		it('restores no asset ledger when start runs from the source tree', async () => {
			vi.stubEnv('NODE_ENV', 'production');
			onTestFinished(() => {
				vi.unstubAllEnvs();
			});
			assetLedgerRestore.run.mockReset();
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-source-tree-start-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [new HtmlPagesPlugin()] });
			const adapter = makeNodeServerAdapter({ appConfig, options: { watch: false } });
			vi.spyOn(ServerRequestPipeline.prototype, 'initializeRouteHandling').mockResolvedValue(undefined);

			await adapter.initialize();
			await adapter.completeInitialization({} as import('node:http').Server);

			expect(assetLedgerRestore.run).not.toHaveBeenCalled();
		});

		it('sets no Processor up at a production start from a complete dist/', async () => {
			vi.stubEnv('NODE_ENV', 'production');
			completeDist.assert.mockImplementationOnce(() => {});
			completeDist.requireModules.mockImplementationOnce(() => ({}));
			assetLedgerRestore.run.mockReset();
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-complete-dist-start-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			const events: string[] = [];
			const processor = new (class extends Processor {
				override async setup(): Promise<void> {
					events.push('processor setup');
				}
				override async restoreBuildOutputs(): Promise<void> {
					events.push('processor restore');
				}
			})({ name: 'absent-processor' });
			const appConfig = await finalizeEcoPagesConfig({ rootDir, processors: [processor] });
			const adapter = makeNodeServerAdapter({ appConfig, options: { watch: false }, requireCompleteDist: true });
			vi.spyOn(ServerRequestPipeline.prototype, 'initializeRouteHandling').mockImplementation(async () => {
				events.push('routes read');
			});

			await adapter.initialize();

			expect(events).toEqual(['routes read']);
			expect(assetLedgerRestore.run).toHaveBeenCalledOnce();
		});

		it('empties dist before an export sets Processors up and keeps what they generate', async () => {
			const { rootDir } = await initializeWith('export');

			expect(fs.existsSync(path.join(rootDir, 'dist', 'client', 'stale.txt'))).toBe(false);
			expect(fs.existsSync(path.join(rootDir, 'dist', 'client', 'generated.txt'))).toBe(true);
		});

		it('leaves Processors and dist alone when a preview only serves an earlier export', async () => {
			const { events, rootDir } = await initializeWith('none');

			expect(events).toEqual(['routes read']);
			expect(fs.existsSync(path.join(rootDir, 'dist', 'client', 'stale.txt'))).toBe(true);
			expect(fs.existsSync(path.join(rootDir, 'dist', 'client', 'logo.svg'))).toBe(false);
			expect(fs.existsSync(path.join(rootDir, 'dist', 'client', 'assets'))).toBe(false);
		});
	});

	describe('app host', () => {
		async function sourceApp(prefix: string) {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			const appConfig = await finalizeEcoPagesConfig({ rootDir });
			vi.spyOn(ServerRequestPipeline.prototype, 'initializeRouteHandling').mockResolvedValue(undefined);
			return appConfig;
		}

		it('constructs no static site generator, static builder or dev session without a host', async () => {
			constructed.names.length = 0;
			const appConfig = await sourceApp('ecopages-hostless-start-');
			const adapter = makeNodeServerAdapter({ appConfig, options: { watch: false }, host: undefined });

			await adapter.initialize();
			await adapter.completeInitialization({} as import('node:http').Server);
			await adapter.dispose();

			expect(constructed.names).toEqual([]);
		});

		it('exports through the build host', async () => {
			const appConfig = await sourceApp('ecopages-host-export-');
			const staticBuilder = { prepareExport: vi.fn(async () => {}), build: vi.fn(async () => {}) };
			const createStaticBuilder = vi.fn(() => staticBuilder as unknown as ServerStaticBuilder);
			const adapter = makeNodeServerAdapter({
				appConfig,
				options: { watch: false },
				runtimeAssetSetup: 'export',
				host: { build: { createStaticBuilder } },
			});

			await adapter.buildStatic();

			expect(createStaticBuilder).toHaveBeenCalledWith(expect.objectContaining({ appConfig }));
			expect(staticBuilder.prepareExport).toHaveBeenCalledOnce();
			expect(staticBuilder.build).toHaveBeenCalledOnce();
		});

		it('refuses an export without a build host', async () => {
			const appConfig = await sourceApp('ecopages-hostless-export-');
			const adapter = makeNodeServerAdapter({
				appConfig,
				options: { watch: false },
				runtimeAssetSetup: 'export',
				host: undefined,
			});

			await expect(adapter.initialize()).rejects.toThrow(
				'Building or previewing an app runs through ecopages build or ecopages preview',
			);
		});
	});

	describe('completeInitialization upgrade wiring', () => {
		const server = {} as import('node:http').Server;

		beforeEach(() => {
			upgrades.attach.mockReset();
		});

		it('attaches user upgrades without a preflight when serving without watch', async () => {
			const adapter = makeNodeServerAdapter({ options: { watch: false } });

			await adapter.completeInitialization(server);

			expect(upgrades.attach).toHaveBeenCalledWith(
				server,
				expect.objectContaining({
					runtimeOrigin: expect.any(String),
					websocketHandlers: expect.any(Map),
				}),
			);
			expect(upgrades.attach.mock.calls[0]?.[1]).not.toHaveProperty('preflight');
		});

		it('attaches the HMR preflight in watch mode', async () => {
			const wiringDone = new Error('stop after upgrade wiring');
			upgrades.attach.mockImplementationOnce(() => {
				throw wiringDone;
			});
			const adapter = makeNodeServerAdapter({ options: { watch: true } });

			await expect(adapter.completeInitialization(server)).rejects.toBe(wiringDone);

			expect(upgrades.attach).toHaveBeenCalledWith(
				server,
				expect.objectContaining({ preflight: expect.any(Function) }),
			);
		});

		it('waits for watch-mode Integration setup before handling requests', async () => {
			const rootDir = path.fromNative(
				fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-watch-integration-readiness-')),
			);
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
			let finishSetup!: () => void;
			const setupGate = new Promise<void>((resolve) => {
				finishSetup = resolve;
			});
			const setupEvents: string[] = [];
			class PendingSetupIntegration extends HtmlPagesPlugin {
				override async setup(): Promise<void> {
					setupEvents.push('started');
					await setupGate;
					setupEvents.push('finished');
				}
			}
			const integration = new PendingSetupIntegration();
			const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [integration] });
			const adapter = makeNodeServerAdapter({ appConfig, options: { watch: true } });
			adapter.setReadyForTest();
			vi.spyOn(ServerRequestPipeline.prototype, 'configureResponseHandlers').mockImplementation(() => {});
			const expectedResponse = new Response('ready');
			const handleSharedRequest = vi
				.spyOn(ServerRequestPipeline.prototype, 'handleSharedRequest')
				.mockResolvedValue(expectedResponse);
			const initialization = adapter.completeInitialization(server);
			const response = adapter.handleServerRequest(new Request('http://localhost:3000/page'));

			try {
				await vi.waitFor(() => expect(setupEvents).toContain('started'));
				await new Promise<void>((resolve) => setImmediate(resolve));

				expect(setupEvents).not.toContain('finished');
				expect(handleSharedRequest).not.toHaveBeenCalled();

				finishSetup();
				await initialization;

				await expect(response).resolves.toBe(expectedResponse);
				expect(setupEvents).toEqual(['started', 'finished']);
				expect(handleSharedRequest).toHaveBeenCalledTimes(1);
			} finally {
				finishSetup();
				await Promise.allSettled([initialization, response]);
				await adapter.dispose();
			}
		});

		it('answers 503 to a network request that waited for readiness while the dev server began restarting', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-watch-restart-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
			let finishSetup!: () => void;
			const setupGate = new Promise<void>((resolve) => {
				finishSetup = resolve;
			});
			class PendingSetupIntegration extends HtmlPagesPlugin {
				override async setup(): Promise<void> {
					await setupGate;
				}
			}
			const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [new PendingSetupIntegration()] });
			const graph = new DevServerGraph(appConfig, {
				outdir: path.join(rootDir, '.eco/server-graph/test'),
				serverEntryPath: path.join(rootDir, 'app.ts'),
				sourceConfig: path.join(rootDir, 'eco.config.ts'),
			});
			requireAppRuntime(appConfig).devServerGraph = graph;
			const adapter = makeNodeServerAdapter({ appConfig, options: { watch: true } });
			adapter.setReadyForTest();
			vi.spyOn(ServerRequestPipeline.prototype, 'configureResponseHandlers').mockImplementation(() => {});
			const handleSharedRequest = vi.spyOn(ServerRequestPipeline.prototype, 'handleSharedRequest');
			const initialization = adapter.completeInitialization(server);
			const response = adapter.handleServerRequest(new Request('http://localhost:3000/page'));

			try {
				graph.requestRestart('app.ts changed');
				finishSetup();
				await initialization;

				const answered = await response;
				expect(answered.status).toBe(503);
				expect(await answered.text()).toContain('app.ts changed');
				expect(handleSharedRequest).not.toHaveBeenCalled();
			} finally {
				finishSetup();
				await Promise.allSettled([initialization, response]);
				await adapter.dispose();
			}
		});

		it('renders a filesystem Page for request-only fetches in watch mode', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-watch-fetch-page-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
			fs.writeFileSync(path.join(rootDir, 'src', 'pages', 'index.html'), '<h1>Request-only page</h1>');
			const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const adapter = new NodeServerAdapter({
				appConfig,
				runtime: appConfig.appRuntime!,
				serveOptions: {},
				options: { watch: true },
				runtimeHost: new NodeRuntimeHost(new NodeHttpRequestBridge()),
			});

			try {
				const response = await adapter.handleRequest(new Request('http://localhost:3000/'));

				expect(response.status).toBe(200);
				expect(await response.text()).toContain('<h1>Request-only page</h1>');
			} finally {
				await adapter.dispose();
			}
		});

		it('handles request-only fetches without waiting for the watch-mode listener', async () => {
			const adapter = makeNodeServerAdapter({ options: { watch: true } });
			adapter.setReadyForTest();
			const expectedResponse = new Response('ready');
			const handleSharedRequest = vi
				.spyOn(ServerRequestPipeline.prototype, 'handleSharedRequest')
				.mockResolvedValue(expectedResponse);

			await expect(adapter.handleRequest(new Request('http://localhost:3000/page'))).resolves.toBe(
				expectedResponse,
			);
			expect(handleSharedRequest).toHaveBeenCalledTimes(1);
		});

		it('does not initialize unused Integrations for request-only API fetches in watch mode', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-watch-fetch-api-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
			let setupCalls = 0;
			class FailingUnusedIntegration extends HtmlPagesPlugin {
				override async setup(): Promise<void> {
					setupCalls += 1;
					throw new Error('Unused Integration must not be initialized');
				}
			}
			const appConfig = await finalizeEcoPagesConfig({
				rootDir,
				integrations: [new FailingUnusedIntegration()],
			});
			const adapter = new NodeServerAdapter({
				appConfig,
				runtime: appConfig.appRuntime!,
				serveOptions: {},
				options: { watch: true },
				apiHandlers: [{ path: '/api/health', method: 'GET', handler: () => new Response('ok') }],
				runtimeHost: new NodeRuntimeHost(new NodeHttpRequestBridge()),
			});

			try {
				const response = await adapter.handleRequest(new Request('http://localhost:3000/api/health'));

				expect(response.status).toBe(200);
				expect(await response.text()).toBe('ok');
				expect(setupCalls).toBe(0);
			} finally {
				await adapter.dispose();
			}
		});

		it('does not initialize unused Integrations for request-only API fetches without watch mode', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-fetch-api-')));
			onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
			fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
			let setupCalls = 0;
			class FailingUnusedIntegration extends HtmlPagesPlugin {
				override async setup(): Promise<void> {
					setupCalls += 1;
					throw new Error('Unused Integration must not be initialized');
				}
			}
			const appConfig = await finalizeEcoPagesConfig({
				rootDir,
				integrations: [new FailingUnusedIntegration()],
			});
			const adapter = new NodeServerAdapter({
				appConfig,
				runtime: appConfig.appRuntime!,
				serveOptions: {},
				options: { watch: false },
				apiHandlers: [{ path: '/api/health', method: 'GET', handler: () => new Response('ok') }],
				runtimeHost: new NodeRuntimeHost(new NodeHttpRequestBridge()),
			});

			try {
				const response = await adapter.handleRequest(new Request('http://localhost:3000/api/health'));

				expect(response.status).toBe(200);
				expect(await response.text()).toBe('ok');
				expect(setupCalls).toBe(0);
			} finally {
				await adapter.dispose();
			}
		});

		it('greets an HMR socket with what its page says about itself right after subscribing it', async () => {
			const wiringDone = new Error('stop after upgrade wiring');
			upgrades.attach.mockImplementationOnce(() => {
				throw wiringDone;
			});
			const calls: string[] = [];
			vi.spyOn(devRuntime.bridge, 'subscribe').mockImplementation(() => {
				calls.push('subscribe');
			});
			const greetClient = vi.spyOn(devRuntime.hmrManager, 'greetClient').mockImplementation(() => {
				calls.push('greetClient');
			});
			const adapter = makeNodeServerAdapter({ options: { watch: true } });
			await expect(adapter.completeInitialization(server)).rejects.toBe(wiringDone);
			const { preflight } = upgrades.attach.mock.calls[0][1] as {
				preflight: (req: { url: string }, socket: unknown, head: unknown) => boolean;
			};

			expect(preflight({ url: '/_hmr?browserBuild=abc.2&change=7' }, { on: () => {} }, Buffer.alloc(0))).toBe(
				true,
			);

			expect(calls).toEqual(['subscribe', 'greetClient']);
			expect(greetClient).toHaveBeenCalledWith(devRuntime.socket, { build: 'abc.2', change: 7 });
		});
	});

	it('reloads the browser for a public-directory edit', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.join(os.tmpdir(), 'ecopages-host-reload') });
		appConfig.integrations = [];
		const adapter = makeNodeServerAdapter({ appConfig });
		vi.spyOn(ServerRequestPipeline.prototype, 'configureResponseHandlers').mockImplementation(() => {});
		let emitFileChange: ((change: { type: 'change'; path: string }) => void) | undefined;
		const watch = vi.spyOn(fileSystem, 'watch').mockImplementation((_paths, options) => {
			emitFileChange = options.onChange;
			return { ready: Promise.resolve(), add: vi.fn(async () => {}), close: vi.fn(async () => {}) };
		});
		onTestFinished(() => watch.mockRestore());
		devBridge.reload.mockClear();

		await adapter.completeInitialization({} as import('node:http').Server);
		emitFileChange?.({ type: 'change', path: path.join(appConfig.absolutePaths.publicDir, 'robots.txt') });

		await vi.waitFor(() => expect(devBridge.reload).toHaveBeenCalledTimes(1));
	});

	it('completes initialization while a prewarm render is pending and waits for it before Integration teardown', async () => {
		const shutdownEvents: string[] = [];
		class ResourceIntegration extends HtmlPagesPlugin {
			override async setup(): Promise<void> {}
			override async teardown(): Promise<void> {
				shutdownEvents.push('teardown');
			}
		}
		const appConfig = await finalizeEcoPagesConfig({
			rootDir: path.join(os.tmpdir(), 'ecopages-pending-prewarm'),
			devPrewarmPaths: ['/slow-page'],
			integrations: [new ResourceIntegration()],
		});
		const adapter = makeNodeServerAdapter({ appConfig, options: { watch: true } });
		const subscription = vi
			.spyOn(ProjectWatcher.prototype, 'createWatcherSubscription')
			.mockResolvedValue(undefined as never);
		onTestFinished(() => subscription.mockRestore());

		let finishPageRender!: () => void;
		const pageRenderPending = new Promise<Response>((resolve) => {
			finishPageRender = () =>
				resolve(
					new Response('<html><body>Slow Page</body></html>', { headers: { 'Content-Type': 'text/html' } }),
				);
		});

		let markRenderStarted!: () => void;
		const renderStartedPromise = new Promise<void>((resolve) => {
			markRenderStarted = resolve;
		});

		vi.spyOn(ServerRouteHandler.prototype, 'resolvePagePath').mockReturnValue(undefined);
		vi.spyOn(ServerRouteHandler.prototype, 'handleResponse').mockImplementation(async () => {
			markRenderStarted();
			const response = await pageRenderPending;
			shutdownEvents.push('render finished');
			return response;
		});

		await adapter.completeInitialization({} as import('node:http').Server);
		await renderStartedPromise;

		let disposed = false;
		const disposal = adapter.dispose().then(() => {
			disposed = true;
		});
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect(disposed).toBe(false);
		expect(shutdownEvents).toEqual([]);

		finishPageRender();
		await disposal;
		expect(shutdownEvents).toEqual(['render finished', 'teardown']);
	});

	it('reports a failed preview stop and a failed dev-session dispose together and still tears down Integrations', async () => {
		const teardown = vi.fn(async () => {});
		class ResourceIntegration extends HtmlPagesPlugin {
			override async setup(): Promise<void> {}
			override async teardown(): Promise<void> {
				await teardown();
			}
		}
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-dispose-errors-')));
		onTestFinished(() => fs.rmSync(rootDir, { recursive: true, force: true }));
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [new ResourceIntegration()] });
		fs.mkdirSync(appConfig.absolutePaths.distDir, { recursive: true });
		const runtimeHost = new NodeRuntimeHost(new NodeHttpRequestBridge());
		const adapter = makeNodeServerAdapter(
			{ appConfig, serveOptions: { hostname: '127.0.0.1', port: 0 }, options: { watch: true } },
			runtimeHost,
		);
		const subscription = vi
			.spyOn(ProjectWatcher.prototype, 'createWatcherSubscription')
			.mockResolvedValue(undefined as never);
		onTestFinished(() => subscription.mockRestore());
		const destroyBridge = vi.spyOn(devRuntime.bridge, 'destroy').mockImplementationOnce(() => {
			throw new Error('bridge destroy failed');
		});
		onTestFinished(() => destroyBridge.mockRestore());
		const startServer = vi.spyOn(runtimeHost, 'start');
		const stopServer = runtimeHost.stop.bind(runtimeHost);
		vi.spyOn(runtimeHost, 'stop').mockRejectedValueOnce(new Error('preview close failed'));

		await adapter.completeInitialization({} as import('node:http').Server);
		expect(await adapter.servePreviewOnly()).toBeDefined();
		const previewServer = await startServer.mock.results[0]!.value;
		onTestFinished(() => stopServer(previewServer));

		const disposal = adapter.dispose();

		await expect(disposal).rejects.toBeInstanceOf(AggregateError);
		const { errors } = (await disposal.catch((error: unknown) => error)) as AggregateError;
		expect(errors.map((error: Error) => error.message)).toEqual(['bridge destroy failed', 'preview close failed']);
		expect(teardown).toHaveBeenCalledOnce();
	});

	it('does not enter a build queue scope on production API and Page requests', async () => {
		const { withRequestScope } = await requestApiAndPageWithBuildScopeCapture(false);

		expect(withRequestScope).not.toHaveBeenCalled();
	});

	it('enters a build queue scope on development API and Page requests', async () => {
		const { withRequestScope } = await requestApiAndPageWithBuildScopeCapture(true);

		expect(withRequestScope).toHaveBeenCalledTimes(2);
	});

	it('prewarms each path a Processor added after finalization once', async () => {
		const appConfig = await finalizeEcoPagesConfig({
			rootDir: path.join(os.tmpdir(), 'ecopages-prewarm-build-inputs'),
		});
		appConfig.devPrewarmPaths = ['/prewarmed', '/prewarmed'];
		const prewarmed: string[] = [];
		const handleResponse = vi
			.spyOn(ServerRouteHandler.prototype, 'handleResponse')
			.mockImplementation(async (request: Request) => {
				if (new URL(request.url).pathname === '/prewarmed') {
					prewarmed.push(request.url);
				}
				return new Response('ok');
			});
		onTestFinished(() => handleResponse.mockRestore());
		vi.spyOn(ServerRouteHandler.prototype, 'resolvePagePath').mockReturnValue(undefined);
		const adapter = makeNodeServerAdapter({ appConfig, options: { watch: true } });
		const subscription = vi
			.spyOn(ProjectWatcher.prototype, 'createWatcherSubscription')
			.mockResolvedValue(undefined as never);
		onTestFinished(() => subscription.mockRestore());

		await adapter.completeInitialization({} as import('node:http').Server);
		await vi.waitFor(() => expect(prewarmed).toHaveLength(1));

		await adapter.dispose();

		expect(prewarmed).toHaveLength(1);
	});
});
