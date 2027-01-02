import { compileApiRoutes, type ServedRoute } from '../http/api-request-pipeline.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { injectDevClientRuntimes } from '../../../hmr/dev-client-runtime.ts';
import { serveDevDocument } from '../hmr/hmr-html-response.ts';
import { DEV_STALE_DOCUMENT_META } from '../../../hmr/dev-recovery-script.ts';
import type { AppRuntime } from '../../../config/assembly/app-runtime.ts';
import { createAppRuntime } from '../../../config/assembly/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../../../config/assembly/finalize-config.ts';
import { useEmptyServerModules } from '../../../__fixtures__/runtime/empty-server-modules.ts';
import { attachDevServerGraph } from '../../../build/server/dev-server-graph.test-helpers.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { DEV_CHANGE_META } from '../../../client/navigation-attributes.ts';
import type { ApiHandler, ErrorHandler, IHmrManager, StaticRoute } from '../../../types/contracts.ts';
import { eco } from '../../../eco/eco.ts';
import { createViewReference } from '../../../build/server/view-reference.ts';
import { HttpError } from '../../../errors/http-error.ts';
import { testIntegration } from '../../../__fixtures__/test-integration.ts';
import { StringMarkupRenderer } from '../../../route-renderer/orchestration/string-markup-renderer.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import { ServerRequestPipeline } from './server-request-pipeline.ts';
import type { RequestPath } from '../../../router/server/request-path.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { prebuildProductionPageBrowserGraphs } from '../../../static-site-generator/production-page-browser-graph-prebuild.ts';
import { restoreProductionBrowserBuild } from './restore-production-browser-build.ts';
import { contentHash } from '../../../utils/content-hash.ts';
import { setupAppRuntimeIntegrations } from '../../../build/app-build-manifest-runtime.ts';
import { attachBuildRuntime } from '../../../config/assembly/build-runtime.ts';

const tempRoots: string[] = [];

function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

const HMR_CLIENT_URL = '/assets/vendors/hmr-client.js';

/** Serves dev documents as `HmrManager` does, through whatever `injectDevClientRuntimes` the fake defines. */
const servesDevDocuments = {
	serveDevDocument(
		this: Pick<IHmrManager, 'injectDevClientRuntimes'>,
		request: Request,
		response: Response,
		change: number,
	) {
		return serveDevDocument(request, response, (document) => this.injectDevClientRuntimes(document, change));
	},
};

function createHmrAssetManager(enabled = true): IHmrManager {
	return {
		registerEntrypoint: vi.fn(),
		registerScriptEntrypoint: vi.fn(),
		invalidateCompiledModules: vi.fn(),
		markFilesChanged: vi.fn(),
		settleBuildErrors: vi.fn(async () => {}),
		markPluginModulesStale: vi.fn(),
		registerEntrypoints: vi.fn(),
		resolveModuleUrl: vi.fn(),
		registerStrategy: vi.fn(),
		registerDevTransformContributor: vi.fn(),
		setEnabled: vi.fn(),
		stop: vi.fn(),
		isEnabled: vi.fn(() => enabled),
		broadcast: vi.fn(),
		getWatchedFiles: vi.fn(() => new Map()),
		getRegisteredEntrypoints: vi.fn(() => new Map()),
		tryHandleDevClientRequest: vi.fn(async () => null),
		getLatestChange: vi.fn(() => 0),
		injectDevClientRuntimes: (response: Response, change: number) =>
			injectDevClientRuntimes(response, {
				change,
				resolveRuntimes: async () => ({ snapshot: { version: 'test.1', reset: 0 }, urls: [HMR_CLIENT_URL] }),
				isCurrentSnapshot: () => true,
				isVendorOutput: (pathname) => pathname === HMR_CLIENT_URL,
				isRetiredVendorOutput: () => false,
			}),
		...servesDevDocuments,
		getDevToolbarContribution: vi.fn(),
		getDefaultContext: vi.fn(),
		handleFileChanges: vi.fn(),
		reportBuildError: vi.fn(),
		updatesPage: vi.fn(() => true),
		appliesInPlaceOnForeignPages: vi.fn(() => false),
	};
}

class TestServerRequestPipeline extends ServerRequestPipeline {
	public async handleRequest(request: Request): Promise<Response> {
		this.runtime.build!.hmr = createHmrAssetManager();
		return await this.handleSharedRequest(request, {
			apiRoutes: compileApiRoutes([]),
		});
	}

	public async handleSharedRequestForTest(
		request: Request,
		apiHandlers: ApiHandler[],
		hmrManager?: IHmrManager,
	): Promise<Response> {
		this.runtime.build!.hmr = hmrManager ?? null;
		return await this.handleSharedRequest(request, {
			apiRoutes: compileApiRoutes(apiHandlers),
		});
	}

	public setRouteHandlerForTest(
		handleResponse: (request: Request, context: unknown, requestPath: RequestPath) => Promise<Response>,
	): void {
		this.routeHandler = {
			handleResponse,
		} as any;
	}

	public async handleUnexpectedRequestErrorForTest(
		error: unknown,
		request: Request,
		errorHandler: ErrorHandler,
	): Promise<Response> {
		return await this.handleUnexpectedRequestError(error, request, {
			apiRoutes: compileApiRoutes([]),
			errorHandler,
		});
	}

	public setWatchModeForTest(watch: boolean): void {
		(this as unknown as { watchMode: boolean }).watchMode = watch;
	}

	public createPageCacheServiceForTest() {
		return this['createSharedPageCacheServiceFromConfig']();
	}

	constructor(rootDir: string, appConfig?: EcoPagesAppConfig, options: { watch?: boolean; basePath?: string } = {}) {
		const config =
			appConfig ??
			({
				rootDir,
				distDir: 'dist',
				baseUrl: 'http://localhost:3000',
				basePath: options.basePath ?? '',
				loaders: new Map(),
				processors: new Map(),
				integrations: [],
			} as unknown as EcoPagesAppConfig);
		const runtime: AppRuntime = config.appRuntime ?? createAppRuntime(config);
		attachBuildRuntime(config);
		super({
			appConfig: config,
			runtime,
			watch: options.watch,
		});
	}
}

test.each([
	{ name: 'disabled by default in watch mode', watch: true, enabled: undefined, expected: false },
	{ name: 'enabled in watch mode when opted in', watch: true, enabled: true, expected: true },
	{ name: 'enabled by default outside watch mode', watch: false, enabled: undefined, expected: true },
	{ name: 'disabled when explicitly disabled', watch: false, enabled: false, expected: false },
])('ServerRequestPipeline leaves page caching $name', async ({ watch, enabled, expected }) => {
	const rootDir = createTempRoot('ecopages-shared-server-cache-config');
	const appConfig = await finalizeEcoPagesConfig({
		rootDir,
		integrations: [],
		cache: enabled === undefined ? undefined : { enabled },
	});
	const adapter = new TestServerRequestPipeline(rootDir, appConfig, { watch });

	assert.equal(adapter.createPageCacheServiceForTest() !== null, expected);
});

test('ServerRequestPipeline dispatches matching API handlers before filesystem routes', async () => {
	const rootDir = createTempRoot('ecopages-shared-server-api-dispatch');
	const adapter = new TestServerRequestPipeline(rootDir);
	adapter.setRouteHandlerForTest(async () => new Response('filesystem'));

	const response = await adapter.handleSharedRequestForTest(
		new Request('http://localhost/api/posts/123', { method: 'GET' }),
		[
			{
				path: '/api/posts/[id]',
				method: 'GET',
				handler: ({ params }) => new Response(`api:${params.id}`),
			},
		],
	);

	assert.equal(response.status, 200);
	assert.equal(await response.text(), 'api:123');
});

test('ServerRequestPipeline answers a malformed path escape with HTTP 400 before any route', async () => {
	const adapter = new TestServerRequestPipeline(createTempRoot('ecopages-shared-server-malformed'));
	const routeHandler = vi.fn(async () => new Response('filesystem'));
	adapter.setRouteHandlerForTest(routeHandler);

	const response = await adapter.handleSharedRequestForTest(new Request('http://localhost/api/posts/%E0%A4%A'), [
		{ path: '/api/posts/[slug]', method: 'GET', handler: () => new Response('unreachable') },
	]);

	assert.equal(response.status, 400);
	expect(routeHandler).not.toHaveBeenCalled();
});

describe('ServerRequestPipeline under a Base Path', () => {
	const createAdapter = () =>
		new TestServerRequestPipeline(createTempRoot('ecopages-shared-server-base-path'), undefined, {
			basePath: '/sub',
		});

	test('matches the Site Path while the handler sees the public URL', async () => {
		const adapter = createAdapter();
		adapter.setRouteHandlerForTest(async () => new Response('filesystem'));

		const response = await adapter.handleSharedRequestForTest(new Request('http://host/sub/whoami/7?x=1'), [
			{
				path: '/whoami/[id]',
				method: 'GET',
				handler: ({ request, params }) => Response.json({ url: request.url, params }),
			},
		]);

		expect(await response.json()).toEqual({ url: 'http://host/sub/whoami/7?x=1', params: { id: '7' } });
	});

	test('hands the route handler the original request and its Site Path', async () => {
		const adapter = createAdapter();
		const routeHandler = vi.fn(async () => new Response('filesystem'));
		adapter.setRouteHandlerForTest(routeHandler);
		const request = new Request('http://host/sub/docs/a%20b');

		await adapter.handleSharedRequestForTest(request, []);

		expect(routeHandler).toHaveBeenCalledWith(request, expect.anything(), {
			pathname: '/docs/a%20b',
			segments: ['docs', 'a b'],
		});
	});

	test('redirects the bare prefix with 308, keeping the query, for any method', async () => {
		const adapter = createAdapter();

		const response = await adapter.handleSharedRequestForTest(
			new Request('http://host/sub?x=1', { method: 'POST', body: 'payload' }),
			[],
		);

		expect(response.status).toBe(308);
		expect(response.headers.get('Location')).toBe('/sub/?x=1');
	});

	test.each(['/', '/about', '/subway', '/Sub/about'])(
		'answers %s, outside the prefix, with a plain 404 and no route',
		async (pathname) => {
			const adapter = createAdapter();
			const routeHandler = vi.fn(async () => new Response('filesystem'));
			adapter.setRouteHandlerForTest(routeHandler);

			const response = await adapter.handleSharedRequestForTest(new Request(`http://host${pathname}`), [
				{ path: '/about', method: 'GET', handler: () => new Response('api') },
			]);

			expect(response.status).toBe(404);
			expect(await response.text()).toBe('Not Found');
			expect(routeHandler).not.toHaveBeenCalled();
		},
	);
});

test('ServerRequestPipeline falls back to the route handler when no API handler matches', async () => {
	const rootDir = createTempRoot('ecopages-shared-server-route-fallback');
	const adapter = new TestServerRequestPipeline(rootDir);
	adapter.setRouteHandlerForTest(async () => new Response('filesystem'));

	const response = await adapter.handleSharedRequestForTest(
		new Request('http://localhost/blog/post-1', { method: 'GET' }),
		[
			{
				path: '/api/posts/[id]',
				method: 'GET',
				handler: () => new Response('api'),
			},
		],
	);

	assert.equal(response.status, 200);
	assert.equal(await response.text(), 'filesystem');
});

test('ServerRequestPipeline injects HMR script into HTML responses in watch mode', async () => {
	const rootDir = createTempRoot('ecopages-shared-server-hmr-inject');
	const adapter = new TestServerRequestPipeline(rootDir);
	adapter.setWatchModeForTest(true);
	const hmrManager = createHmrAssetManager();
	adapter.setRouteHandlerForTest(
		async () =>
			new Response('<html><body></body></html>', {
				headers: { 'Content-Type': 'text/html' },
			}),
	);

	const response = await adapter.handleSharedRequestForTest(new Request('http://localhost/test'), [], hmrManager);
	const text = await response.text();

	assert.ok(
		text.includes(
			`<script type="module" src="${HMR_CLIENT_URL}?g=test.1" blocking="render" data-eco-dev></script>`,
		),
	);
	assert.equal(response.headers.get('Cache-Control'), 'no-store, must-revalidate');
});

test('ServerRequestPipeline leaves HTML responses untouched while the HMR manager is disabled', async () => {
	const rootDir = createTempRoot('ecopages-shared-server-hmr-no-inject');
	const adapter = new TestServerRequestPipeline(rootDir);
	adapter.setWatchModeForTest(true);
	const hmrManager = createHmrAssetManager(false);
	adapter.setRouteHandlerForTest(
		async () =>
			new Response('<html><body></body></html>', {
				headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' },
			}),
	);

	const response = await adapter.handleSharedRequestForTest(new Request('http://localhost/test'), [], hmrManager);

	assert.equal(await response.text(), '<html><body></body></html>');
	assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
});

test('ServerRequestPipeline keeps an HTML error response out of the browser cache only in watch mode', async () => {
	const rootDir = createTempRoot('ecopages-shared-server-unexpected-error');
	const adapter = new TestServerRequestPipeline(rootDir);
	const renderErrorPage: ErrorHandler = () =>
		new Response('<html><body>Error</body></html>', {
			status: 500,
			headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' },
		});
	const handle = () =>
		adapter.handleUnexpectedRequestErrorForTest(
			new Error('boom'),
			new Request('http://localhost/test'),
			renderErrorPage,
		);

	const outsideWatch = await handle();
	assert.equal(outsideWatch.headers.get('Cache-Control'), 'public, max-age=60');

	adapter.setWatchModeForTest(true);
	const inWatch = await handle();
	assert.equal(inWatch.status, 500);
	assert.equal(await inWatch.text(), '<html><body>Error</body></html>');
	assert.equal(inWatch.headers.get('Cache-Control'), 'no-store, must-revalidate');
});

test('ServerRequestPipeline names the change a page was asked for at, not one that came while it rendered', async () => {
	vi.stubEnv('NODE_ENV', 'development');
	onTestFinished(() => {
		vi.unstubAllEnvs();
	});
	const adapter = new TestServerRequestPipeline(createTempRoot('ecopages-shared-server-change-stamp'));
	adapter.setWatchModeForTest(true);
	let latestChange = 4;
	const hmrManager = { ...createHmrAssetManager(), getLatestChange: () => latestChange };
	adapter.setRouteHandlerForTest(async () => {
		latestChange = 5;
		return new Response('<html><head></head></html>', { headers: { 'Content-Type': 'text/html' } });
	});

	const response = await adapter.handleSharedRequestForTest(new Request('http://localhost/test'), [], hmrManager);

	assert.ok((await response.text()).includes(`<meta name="${DEV_CHANGE_META}" content="4"`));
});

test('ServerRequestPipeline refuses a page whose vendor script an install moved, with the error document that recovers, and renders it once', async () => {
	vi.stubEnv('NODE_ENV', 'development');
	onTestFinished(() => {
		vi.unstubAllEnvs();
	});
	const adapter = new TestServerRequestPipeline(createTempRoot('ecopages-shared-server-retired-vendor'));
	adapter.setWatchModeForTest(true);
	const hmrManager = {
		...createHmrAssetManager(),
		injectDevClientRuntimes: (response: Response, change: number) =>
			injectDevClientRuntimes(response, {
				change,
				resolveRuntimes: async () => ({ snapshot: { version: 'test.1', reset: 0 }, urls: [] }),
				isCurrentSnapshot: () => true,
				isVendorOutput: () => false,
				isRetiredVendorOutput: (pathname) => pathname === '/assets/vendors/lib.11111111.js',
			}),
	};
	let renders = 0;
	adapter.setRouteHandlerForTest(async () => {
		renders += 1;
		return new Response('<html><head><script src="/assets/vendors/lib.11111111.js"></script></head></html>', {
			headers: { 'Content-Type': 'text/html' },
		});
	});

	const response = await adapter.handleSharedRequestForTest(new Request('http://localhost/test'), [], hmrManager);
	const html = await response.text();

	assert.equal(renders, 1);
	assert.equal(response.status, 500);
	assert.ok(response.headers.get('Cache-Control')?.includes('no-store'));
	assert.ok(html.includes('lib.11111111.js'));
	assert.ok(html.includes(`<meta name="${DEV_STALE_DOCUMENT_META}"`));
	assert.ok(html.includes('eco-dev-recovery'));
});

test('ServerRequestPipeline answers an HTML request with an uncached error document that names a failed HMR client build', async () => {
	vi.stubEnv('NODE_ENV', 'development');
	onTestFinished(() => {
		vi.unstubAllEnvs();
	});
	const rootDir = createTempRoot('ecopages-shared-server-hmr-client-failure');
	const adapter = new TestServerRequestPipeline(rootDir);
	adapter.setWatchModeForTest(true);
	const cause = 'Failed to build the HMR client: Unexpected end of JSON input';
	const hmrManager = {
		...createHmrAssetManager(),
		injectDevClientRuntimes: async () => {
			throw new Error(cause);
		},
	};
	adapter.setRouteHandlerForTest(
		async () => new Response('<html><body></body></html>', { headers: { 'Content-Type': 'text/html' } }),
	);
	const response = await adapter.handleSharedRequestForTest(new Request('http://localhost/test'), [], hmrManager);

	assert.equal(response.status, 500);
	assert.match(response.headers.get('Content-Type') ?? '', /^text\/html/u);
	assert.equal(response.headers.get('Cache-Control'), 'no-store, must-revalidate');
	assert.match(await response.text(), /Failed to build the HMR client: Unexpected end of JSON input/u);
});

test('RouteRegistry page module adapter loads page modules through integration renderers', async () => {
	const rootDir = createTempRoot('ecopages-route-registry-page-module-adapter');
	const config = await finalizeEcoPagesConfig({ rootDir });
	const adapter = new TestServerRequestPipeline(rootDir);
	(adapter as unknown as { appConfig: typeof config }).appConfig = config;

	const loadPageModule = vi.fn(async () => ({
		default: {
			paths: async () => [],
		},
	}));
	const getPageRenderer = vi.fn(() => ({
		loadPageModule,
		execute: vi.fn(),
	}));
	(adapter as unknown as { routeRendererFactory: { getPageRenderer: typeof getPageRenderer } }).routeRendererFactory =
		{ getPageRenderer };

	const pageModuleAdapter = (
		adapter as unknown as {
			createRouteRegistryPageModuleAdapter: () => { loadPageModule: (filePath: string) => Promise<unknown> };
		}
	).createRouteRegistryPageModuleAdapter();
	const result = await pageModuleAdapter.loadPageModule('/pages/blog/[slug].tsx');

	assert.deepEqual(getPageRenderer.mock.calls, [['/pages/blog/[slug].tsx']]);
	assert.deepEqual(loadPageModule.mock.calls, [['/pages/blog/[slug].tsx']]);
	assert.equal(typeof (result as { paths?: unknown }).paths, 'function');
});

describe('ServerRequestPipeline endpoint files', () => {
	const helpersPath = JSON.stringify('@ecopages/core');
	const textBodySchema = `{
		'~standard': {
			version: 1,
			vendor: 'test',
			validate: (value) =>
				typeof value?.text === 'string' ? { value } : { issues: [{ message: 'text is required' }] },
		},
	}`;

	class StringRenderer extends StringMarkupRenderer {
		name = 'string';
		override async getHtmlTemplate() {
			return ({ children }: { children?: unknown }) => `<html><body>${String(children ?? '')}</body></html>`;
		}
	}
	const stringIntegration = () =>
		testIntegration({
			name: 'string',
			extensions: ['.string.ts'],
			renderer: StringRenderer,
		});

	async function createEndpointApp(
		files: Record<string, string>,
		options: {
			apiHandlers?: ServedRoute[];
			errorHandler?: ErrorHandler;
			staticRoutes?: StaticRoute[];
			prepareProductionBuild?: boolean;
		} = {},
	) {
		const rootDir = createTempRoot('ecopages-endpoint-files');
		if (options.prepareProductionBuild) {
			const scope = path.join(rootDir, 'node_modules', '@ecopages');
			fs.mkdirSync(scope, { recursive: true });
			fs.symlinkSync(
				path.fromFileUrl(new URL('../../../../', import.meta.url)),
				path.join(scope, 'core'),
				'junction',
			);
		}
		for (const [file, source] of Object.entries(files)) {
			const filePath = path.join(rootDir, 'src', 'pages', file);
			fs.mkdirSync(path.dirname(filePath), { recursive: true });
			fs.writeFileSync(filePath, source);
		}
		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, integrations: [stringIntegration()] },
			options.prepareProductionBuild ? { globalScriptResolution: 'browser-build' } : undefined,
		);
		await attachDevServerGraph(appConfig);
		const pipeline = new ServerRequestPipeline({ appConfig, runtime: appConfig.appRuntime!, watch: false });
		const apiHandlers = options.apiHandlers ?? [];
		const initialize = () =>
			pipeline.initializeRouteHandling({ staticRoutes: options.staticRoutes ?? [], apiHandlers });
		await initialize();

		return {
			rootDir,
			appConfig,
			pipeline,
			initialize,
			fetch: (url: string, init?: RequestInit) =>
				pipeline.handleSharedRequest(new Request(`http://localhost${url}`, init), {
					apiRoutes: compileApiRoutes(apiHandlers),
					errorHandler: options.errorHandler,
				}),
		};
	}

	test.each([
		{ name: 'a Dynamic Page', url: '/dynamic/', status: 200, text: '<p>Dynamic Page</p>', stamped: true },
		{ name: 'an app.static() Page', url: '/explicit/', status: 200, text: '<p>Explicit Route</p>', stamped: true },
		{ name: 'a custom error Page', url: '/missing', status: 404, text: '<p>Custom not found</p>', stamped: true },
		{ name: 'a default error Page', url: '/broken/', status: 500, text: 'Something went wrong', stamped: false },
	])(
		'names the restored browser build in $name only when it runs a script',
		async ({ url, status, text, stamped }) => {
			vi.stubEnv('NODE_ENV', 'production');
			vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const explicitPage = eco.page({
				integration: 'string',
				render: () => '<p>Explicit Route</p><script>go()</script>',
			});
			const app = await createEndpointApp(
				{
					'dynamic.string.ts': `import { eco } from '@ecopages/core';
					export default eco.page({ cache: 'dynamic', render: () => '<p>Dynamic Page</p><script>go()</script>' });`,
					'404.string.ts': `import { eco } from '@ecopages/core';
					export default eco.page({ render: () => '<p>Custom not found</p><script>go()</script>' });`,
					'broken.string.ts': `import { eco } from '@ecopages/core';
					export default eco.page({ render: () => { throw new Error('test failure'); } });`,
				},
				{
					prepareProductionBuild: true,
					staticRoutes: [{ path: '/explicit', loader: async () => ({ default: explicitPage }) }],
				},
			);
			const ledger = app.appConfig.appRuntime!.processedAssets;
			await setupAppRuntimeIntegrations({ appConfig: app.appConfig });
			await prebuildProductionPageBrowserGraphs(
				useEmptyServerModules(app.appConfig),
				['dynamic', '404', 'broken'].map((file) => ({
					routeFile: path.join(app.rootDir, 'src/pages', `${file}.string.ts`),
				})),
				app.pipeline.getStaticBuildContext().routeRendererFactory,
			);
			ledger.clearBuildOutputs();
			await restoreProductionBrowserBuild(app.appConfig, { seal: false });

			vi.unstubAllEnvs();
			const response = await app.fetch(url);
			const html = await response.text();

			assert.equal(response.status, status, html);
			assert.ok(html.includes(text), html);
			assert.deepEqual(
				html.match(/<meta name="eco-browser-build"[^>]*>/g),
				stamped ? [`<meta name="eco-browser-build" content="${contentHash('')}">`] : null,
			);
		},
	);

	test('answers a request with the handler exported for its method', async () => {
		const app = await createEndpointApp({
			'health.api.ts': `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ handler: ({ response }) => response.json({ ok: true }) });
				export const notAMethod = 'ignored';`,
		});

		const response = await app.fetch('/health');

		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { ok: true });
	});

	test('answers a request to a JavaScript endpoint file', async () => {
		const app = await createEndpointApp({
			'greet.api.js': `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ handler: ({ response }) => response.json({ hello: 'js' }) });`,
		});

		const response = await app.fetch('/greet');

		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { hello: 'js' });
	});

	test('keeps answering an existing route when the response handlers are rebuilt while a route refresh scans', async () => {
		const app = await createEndpointApp({
			'health.api.ts': `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ handler: ({ response }) => response.json({ ok: true }) });`,
		});
		let releaseScan!: () => void;
		const scanHeld = new Promise<void>((resolve) => {
			releaseScan = resolve;
		});
		const scan = RouteRegistry.prototype.init;
		vi.spyOn(RouteRegistry.prototype, 'init').mockImplementationOnce(async function (this: RouteRegistry) {
			await scanHeld;
			return await scan.call(this);
		});

		const refresh = app.pipeline.createWatchRefreshCallback({ staticRoutes: [], apiHandlers: [] })();
		app.pipeline.configureResponseHandlers({ staticRoutes: [] });
		const response = await app.fetch('/health');
		releaseScan();
		await refresh;

		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { ok: true });
	});

	test('keeps the newer registry when an older route refresh finishes last', async () => {
		const endpoint = (body: string) => `import { defineGet } from ${helpersPath};
			export const GET = defineGet({ handler: ({ response }) => response.json(${body}) });`;
		const app = await createEndpointApp({ 'health.api.ts': endpoint('{ ok: true }') });
		let releaseOlder!: () => void;
		const olderHeld = new Promise<void>((resolve) => {
			releaseOlder = resolve;
		});
		let olderScanned!: () => void;
		const olderScan = new Promise<void>((resolve) => {
			olderScanned = resolve;
		});
		const scan = RouteRegistry.prototype.init;
		vi.spyOn(RouteRegistry.prototype, 'init').mockImplementationOnce(async function (this: RouteRegistry) {
			await scan.call(this);
			olderScanned();
			await olderHeld;
		});
		const refresh = app.pipeline.createWatchRefreshCallback({ staticRoutes: [], apiHandlers: [] });

		const older = refresh();
		await olderScan;
		fs.writeFileSync(path.join(app.rootDir, 'src', 'pages', 'added.api.ts'), endpoint('{ added: true }'));
		await refresh();
		releaseOlder();
		await older;

		const response = await app.fetch('/added');
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { added: true });
	});

	test('keeps the previous registry when a route refresh fails its scan', async () => {
		const app = await createEndpointApp({
			'health.api.ts': `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ handler: ({ response }) => response.json({ ok: true }) });`,
		});
		vi.spyOn(RouteRegistry.prototype, 'init').mockRejectedValueOnce(new Error('scan failed'));
		const onError = vi.fn();

		await app.pipeline.createWatchRefreshCallback({ staticRoutes: [], apiHandlers: [], onError })();

		assert.equal(onError.mock.calls.length, 1);
		const response = await app.fetch('/health');
		assert.equal(response.status, 200);
	});

	test('passes the Template Route params, with a catch-all as an array', async () => {
		const echoParams = `import { defineGet } from ${helpersPath};
			export const GET = defineGet({ handler: ({ params, response }) => response.json(params) });`;
		const app = await createEndpointApp({
			'blog/[slug]/comments.api.ts': echoParams,
			'docs/[...slug].api.ts': echoParams,
		});

		assert.deepEqual(await (await app.fetch('/blog/hello/comments')).json(), { slug: 'hello' });
		assert.deepEqual(await (await app.fetch('/docs/a/b')).json(), { slug: ['a', 'b'] });
	});

	test("answers a path a Generated File does not list with the app's 404, never a file a previous build wrote", async () => {
		const app = await createEndpointApp({
			'notes/[name].txt.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async () => [{ params: { name: 'listed' } }],
					content: ({ params }) => 'note ' + params.name,
				});`,
		});
		const stale = path.join(app.appConfig.absolutePaths.distDir, 'notes', 'old.txt');
		fs.mkdirSync(path.dirname(stale), { recursive: true });
		fs.writeFileSync(stale, 'stale export');

		const unlisted = await app.fetch('/notes/old.txt');

		assert.equal(unlisted.status, 404);
		assert.notEqual(await unlisted.text(), 'stale export');
		assert.equal(await (await app.fetch('/notes/listed.txt')).text(), 'note listed');
	});

	test('answers a catch-all Generated File path that paths lists as one string, as the build expands it', async () => {
		const app = await createEndpointApp({
			'docs/[...slug].txt.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async () => [{ params: { slug: 'guides/intro' } }],
					content: ({ params }) => [params.slug].flat().join('/'),
				});`,
		});

		const response = await app.fetch('/docs/guides/intro.txt');

		assert.equal(response.status, 200);
		assert.equal(await response.text(), 'guides/intro');
	});

	test('answers GET and HEAD on a listed path with the file, its headers derived from the file as start serves it', async () => {
		const app = await createEndpointApp({
			'notes/[name].txt.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async () => [{ params: { name: 'listed' } }],
					content: ({ params }) => 'note ' + params.name,
				});`,
		});

		const get = await app.fetch('/notes/listed.txt');
		const head = await app.fetch('/notes/listed.txt', { method: 'HEAD' });
		const post = await app.fetch('/notes/listed.txt', {
			method: 'POST',
			headers: { 'Sec-Fetch-Site': 'same-origin' },
		});

		assert.equal(get.status, 200);
		assert.equal(await get.text(), 'note listed');
		assert.equal(head.status, 200);
		assert.equal(await head.text(), '');
		for (const response of [get, head]) {
			assert.match(response.headers.get('Content-Type') ?? '', /text\/plain/u);
		}
		assert.ok(get.headers.get('ETag'));
		assert.equal(head.headers.get('ETag'), get.headers.get('ETag'));
		assert.equal(post.status, 405);
		assert.equal(post.headers.get('Allow'), 'GET, HEAD');
	});

	describe('an HTML response whose vendor script an install retired', () => {
		const createApp = async () => {
			const respond = `new Response('<html><head><script src="/assets/vendors/lib.11111111.js"></script></head></html>', { headers: { 'Content-Type': 'text/html' } })`;
			const app = await createEndpointApp({
				'save.api.ts': `import { defineGet, definePost } from ${helpersPath};
					export const POST = definePost({ handler: () => {
						globalThis.__ecoPostRuns = (globalThis.__ecoPostRuns ?? 0) + 1;
						return ${respond};
					} });
					export const GET = defineGet({ handler: () => ${respond} });`,
			});
			app.appConfig.appRuntime!.build!.hmr = {
				isEnabled: () => true,
				getLatestChange: () => 0,
				tryHandleDevClientRequest: async () => null,
				...servesDevDocuments,
				injectDevClientRuntimes: (response: Response, change: number) =>
					injectDevClientRuntimes(response, {
						change,
						resolveRuntimes: async () => ({ snapshot: { version: 'test.1', reset: 0 }, urls: [] }),
						isCurrentSnapshot: () => true,
						isVendorOutput: () => false,
						isRetiredVendorOutput: (pathname) => pathname === '/assets/vendors/lib.11111111.js',
					}),
			} as unknown as NonNullable<NonNullable<typeof app.appConfig.appRuntime>['build']>['hmr'];
			return app;
		};

		beforeEach(() => {
			vi.stubEnv('NODE_ENV', 'development');
		});
		afterEach(() => {
			vi.unstubAllEnvs();
			delete (globalThis as { __ecoPostRuns?: number }).__ecoPostRuns;
		});

		test('is answered to a GET with the document that reloads the page', async () => {
			const app = await createApp();

			const response = await app.fetch('/save');
			const html = await response.text();

			assert.equal(response.status, 500);
			assert.ok(html.includes(`<meta name="${DEV_STALE_DOCUMENT_META}"`));
			assert.ok(html.includes('eco-dev-recovery'));
		});

		test('is answered to a POST with a document that does not reload, after the Endpoint ran once', async () => {
			const app = await createApp();

			const response = await app.fetch('/save', {
				method: 'POST',
				headers: { 'Sec-Fetch-Site': 'same-origin' },
				body: 'record',
			});
			const html = await response.text();

			assert.equal((globalThis as { __ecoPostRuns?: number }).__ecoPostRuns, 1);
			assert.equal(response.status, 500);
			assert.ok(!html.includes(DEV_STALE_DOCUMENT_META));
			assert.ok(!html.includes('eco-dev-recovery'));
			assert.ok(html.includes('Reload the page to continue'));
		});
	});

	test('answers a listed .html path with the written bytes and their ETag, and its conditional GET with 304', async () => {
		const page = '<html><head><title>Intro</title></head><body>intro</body></html>';
		const app = await createEndpointApp({
			'notes/[name].html.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async () => [{ params: { name: 'intro' } }],
					content: () => ${JSON.stringify(page)},
				});`,
		});
		app.appConfig.appRuntime!.build!.hmr = {
			isEnabled: () => true,
			getLatestChange: () => 0,
			tryHandleDevClientRequest: async () => null,
			...servesDevDocuments,
			injectDevClientRuntimes: (response: Response, change: number) =>
				injectDevClientRuntimes(response, {
					change,
					resolveRuntimes: async () => ({ snapshot: { version: 'test.1', reset: 0 }, urls: [] }),
					isCurrentSnapshot: () => true,
					isVendorOutput: () => false,
					isRetiredVendorOutput: () => false,
				}),
		} as unknown as NonNullable<NonNullable<typeof app.appConfig.appRuntime>['build']>['hmr'];

		const get = await app.fetch('/notes/intro.html');
		const etag = get.headers.get('ETag');
		const revalidated = await app.fetch('/notes/intro.html', { headers: { 'If-None-Match': etag ?? '' } });

		assert.equal(get.status, 200);
		assert.equal(await get.text(), page);
		assert.ok(etag);
		assert.equal(revalidated.status, 304);
		assert.equal(await revalidated.text(), '');
	});

	test('matches nested paths with a suffixed catch-all app.get route in the bracket spelling', async () => {
		const app = await createEndpointApp(
			{},
			{
				apiHandlers: [
					{
						path: '/docs/[...path].md',
						method: 'GET',
						handler: ({ params, response }) => response.json({ path: params.path }),
					},
				],
			},
		);

		const response = await app.fetch('/docs/core/routing.md');

		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { path: ['core', 'routing'] });
		assert.equal((await app.fetch('/docs/core/routing')).status, 404);
	});

	test('names an app route a wildcard guard does not cover, and no route of an Integration', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
		const route = (routePath: string, more: Partial<ServedRoute> = {}): ServedRoute => ({
			path: routePath,
			method: 'GET',
			handler: () => new Response('ok'),
			...more,
		});
		const middleware: ServedRoute['middleware'] = [(_context, next) => next()];

		try {
			await createEndpointApp(
				{},
				{
					apiHandlers: [
						route('/admin'),
						route('/admin/*', { middleware }),
						route('/orders', { integration: 'orders' }),
						route('/orders/*', { middleware }),
						route('/files'),
						route('/files/*', { middleware, integration: 'files' }),
					],
				},
			);

			const guardWarnings = warn.mock.calls
				.map(String)
				.filter((message) => message.includes('has no middleware'));
			expect(guardWarnings).toEqual([expect.stringContaining('The route GET /admin has no middleware')]);
		} finally {
			warn.mockRestore();
		}
	});

	test('serves an app.get route whose URL ends in a static file extension', async () => {
		const app = await createEndpointApp(
			{},
			{ apiHandlers: [{ path: '/feed.xml', method: 'GET', handler: () => new Response('<feed />') }] },
		);

		const response = await app.fetch('/feed.xml');

		assert.equal(response.status, 200);
		assert.equal(await response.text(), '<feed />');
	});

	test('matches a dotted path that is not a static file with a catch-all route, and leaves a static file path to the assets', async () => {
		const app = await createEndpointApp({
			'docs/[...slug].api.ts': `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ handler: ({ params, response }) => response.json(params.slug) });`,
		});

		const versioned = await app.fetch('/docs/v1.2');

		assert.equal(versioned.status, 200);
		assert.deepEqual(await versioned.json(), ['v1.2']);
		assert.equal((await app.fetch('/docs/site.css')).status, 404);
	});

	test('fails an endpoint that still exports paths with the migration error, naming its file', async () => {
		const error = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
		onTestFinished(() => error.mockRestore());
		const app = await createEndpointApp({
			'notes/[name].txt.api.ts': `import { defineGet } from ${helpersPath};
				export const paths = () => [{ params: { name: 'intro' } }];
				export const GET = defineGet({ handler: ({ response }) => response.text('intro') });`,
		});

		const response = await app.fetch('/notes/intro.txt');

		assert.equal(response.status, 500);
		assert.match(
			error.mock.calls.flat().map(String).join(' '),
			/notes\/\[name\]\.txt\.api\.ts: endpoints no longer export paths\. Move the GET response to a Generated File/u,
		);
	});

	test('reads paths on every request in development, so a change to the listed data shows without a restart', async () => {
		const app = await createEndpointApp({
			'notes/[name].txt.file.ts': `import fs from 'node:fs';
				import { eco } from ${helpersPath};
				const listFile = new URL('./notes.json', import.meta.url);
				export default eco.file({
					paths: async () => JSON.parse(fs.readFileSync(listFile, 'utf8')).map((name) => ({ params: { name } })),
					content: ({ params }) => 'note ' + params.name,
				});`,
		});
		const listFile = path.join(app.rootDir, 'src', 'pages', 'notes', 'notes.json');
		fs.writeFileSync(listFile, JSON.stringify(['intro']));
		assert.equal((await app.fetch('/notes/later.txt')).status, 404);

		fs.writeFileSync(listFile, JSON.stringify(['intro', 'later']));

		const later = await app.fetch('/notes/later.txt');
		assert.equal(later.status, 200);
		assert.equal(await later.text(), 'note later');
	});

	test('rejects a list that names one file twice, as the build rejects it', async () => {
		vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
		const app = await createEndpointApp({
			'notes/[name].txt.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async () => [{ params: { name: 'intro' } }, { params: { name: 'intro' } }],
					content: () => 'intro',
				});`,
		});

		assert.equal((await app.fetch('/notes/intro.txt')).status, 500);
	});

	test('expands paths at the app origin the build uses, whatever origin the request came to', async () => {
		const app = await createEndpointApp({
			'notes/[name].txt.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async ({ runtimeOrigin }) => [{ params: { name: new URL(runtimeOrigin).hostname } }],
					content: ({ params }) => params.name,
				});`,
		});
		app.appConfig.appRuntime!.origin = 'http://localhost:4100';

		const response = await app.pipeline.handleSharedRequest(
			new Request('http://127.0.0.1:4100/notes/localhost.txt'),
			{
				apiRoutes: compileApiRoutes([]),
			},
		);

		assert.equal(await response.text(), 'localhost');
	});

	test('rejects a listed path whose decoded segment holds a slash, as the build rejects it', async () => {
		vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
		const app = await createEndpointApp({
			'notes/[name].txt.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async () => [{ params: { name: 'guides/intro' } }],
					content: () => 'guide',
				});`,
		});

		const response = await app.fetch('/notes/intro.txt');

		assert.equal(response.status, 500);
	});

	test('answers 404 for a listed catch-all path spelled with an encoded slash, whose Params the build never wrote', async () => {
		const app = await createEndpointApp({
			'docs/[...slug].txt.file.ts': `import { eco } from ${helpersPath};
				export default eco.file({
					paths: async () => [{ params: { slug: 'guides/intro' } }],
					content: ({ params }) => JSON.stringify(params.slug),
				});`,
		});

		assert.equal((await app.fetch('/docs/guides%2Fintro.txt')).status, 404);
		assert.equal(await (await app.fetch('/docs/guides/intro.txt')).text(), '["guides","intro"]');
	});

	test('validates the request body against the handler schema', async () => {
		const app = await createEndpointApp({
			'comments.api.ts': `import { definePost } from ${helpersPath};
				export const POST = definePost({
					schema: { body: ${textBodySchema} },
					handler: ({ body, response }) => response.status(201).json(body),
				});`,
		});
		const post = (body: unknown) =>
			app.fetch('/comments', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
				body: JSON.stringify(body),
			});

		assert.equal((await app.fetch('/comments', { method: 'POST' })).status, 403);
		assert.equal((await post({ text: 'hi' })).status, 201);
		const invalid = await post({});
		assert.equal(invalid.status, 400);
		assert.equal((await invalid.json()).error, 'Validation failed');
	});

	test('answers a QUERY request with the exported QUERY handler and validates its body', async () => {
		const app = await createEndpointApp({
			'search.api.ts': `import { defineQuery } from ${helpersPath};
				export const QUERY = defineQuery({
					schema: { body: ${textBodySchema} },
					handler: ({ body, response }) => response.json(body),
				});`,
		});
		const query = (init: RequestInit) => app.fetch('/search', { method: 'QUERY', ...init });
		const json = { 'Content-Type': 'application/json' };

		const answered = await query({ headers: json, body: JSON.stringify({ text: 'hi' }) });
		assert.equal(answered.status, 200);
		assert.deepEqual(await answered.json(), { text: 'hi' });
		assert.equal((await query({ headers: json, body: '{}' })).status, 400);
		assert.equal((await query({ body: new Uint8Array([1]) })).status, 415);
		assert.equal((await app.fetch('/search')).status, 405);
	});

	test('lists QUERY in the Allow header of a 405 for a file that exports it', async () => {
		const app = await createEndpointApp({
			'search.api.ts': `import { defineGet, defineQuery } from ${helpersPath};
				export const QUERY = defineQuery({ handler: () => new Response('query') });
				export const GET = defineGet({ handler: () => new Response('get') });`,
		});

		const deleted = await app.fetch('/search', { method: 'DELETE' });

		assert.equal(deleted.status, 405);
		assert.equal(deleted.headers.get('Allow'), 'GET, QUERY');
	});

	test('answers QUERY with 405 and no QUERY in Allow for a file that exports only GET', async () => {
		const app = await createEndpointApp({
			'search.api.ts': `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ handler: () => new Response('get') });`,
		});

		const queried = await app.fetch('/search', { method: 'QUERY', body: 'q' });

		assert.equal(queried.status, 405);
		assert.equal(queried.headers.get('Allow'), 'GET');
	});

	test('sends a thrown error to app.onError with the handler context', async () => {
		const errorHandler = vi.fn<ErrorHandler>((error, context) =>
			Response.json({ message: (error as Error).message, id: context.params.id }, { status: 418 }),
		);
		const app = await createEndpointApp(
			{
				'posts/[id].api.ts': `import { defineGet } from ${helpersPath};
					export const GET = defineGet({ handler: () => { throw new Error('No post'); } });`,
			},
			{ errorHandler },
		);

		const handled = await app.fetch('/posts/7');

		assert.equal(handled.status, 418);
		assert.deepEqual(await handled.json(), { message: 'No post', id: '7' });
	});

	test('answers a method the file does not export with 405 and the exported methods', async () => {
		const app = await createEndpointApp({
			'comments.api.ts': `import { defineGet, definePost } from ${helpersPath};
				export const POST = definePost({ handler: () => new Response('post') });
				export const GET = defineGet({ handler: () => new Response('get') });`,
		});

		const deleted = await app.fetch('/comments', { method: 'DELETE' });
		assert.equal(deleted.status, 405);
		assert.equal(deleted.headers.get('Allow'), 'GET, POST');
		const head = await app.fetch('/comments', { method: 'HEAD' });
		assert.equal(head.status, 405);
	});

	test.each([
		{
			name: 'exports no method handler',
			source: `export const handler = () => new Response('nope');`,
			message: 'exports no request handler',
		},
		{
			name: 'sets path on a method export',
			source: `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ path: '/x', handler: () => new Response('x') });`,
			message: 'the GET export of the endpoint "/broken" sets path "/x"',
		},
		{
			name: 'exports a handler under another method name',
			source: `import { definePost } from ${helpersPath};
				export const GET = definePost({ handler: () => new Response('x') });`,
			message: 'the GET export of the endpoint "/broken" is a POST handler. Build it with defineGet()',
		},
		{
			name: 'exports a plain function as a method',
			source: `export const GET = () => new Response('x');`,
			message: 'the GET export of the endpoint "/broken" is not a request handler',
		},
	])('fails to load a file that $name, naming the file', async ({ source, message }) => {
		const errorHandler = vi.fn<ErrorHandler>(() => new Response('load error', { status: 500 }));
		const app = await createEndpointApp({ 'broken.api.ts': source }, { errorHandler });

		const response = await app.fetch('/broken');

		assert.equal(response.status, 500);
		const error = errorHandler.mock.calls[0]?.[0] as Error;
		assert.ok(error.message.includes(path.join(app.rootDir, 'src', 'pages', 'broken.api.ts')), error.message);
		assert.ok(error.message.includes(message), error.message);
	});

	test('lets an Explicit Route keep its method on an endpoint pathname and warns once per pair', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
		onTestFinished(() => warn.mockRestore());
		const app = await createEndpointApp(
			{
				'blog/[slug]/comments.api.ts': `import { defineGet, definePost } from ${helpersPath};
					export const GET = defineGet({ handler: () => new Response('file get') });
					export const POST = definePost({ handler: ({ params }) => new Response(\`file post \${params.slug}\`) });`,
			},
			{
				apiHandlers: [
					{ path: '/blog/:slug/comments', method: 'GET', handler: () => new Response('app get') },
					{ path: '/blog/:slug', method: 'GET', handler: () => new Response('app page') },
				],
			},
		);
		await app.initialize();
		fs.writeFileSync(
			path.join(app.rootDir, 'src', 'pages', 'blog', '[slug].api.ts'),
			`import { definePost } from ${helpersPath};
			export const POST = definePost({ handler: () => new Response('file post page') });`,
		);
		await app.initialize();

		assert.equal(await (await app.fetch('/blog/hello/comments')).text(), 'app get');
		assert.equal(
			await (
				await app.fetch('/blog/hello/comments', {
					method: 'POST',
					headers: { 'Sec-Fetch-Site': 'same-origin' },
				})
			).text(),
			'file post hello',
		);
		assert.equal(await (await app.fetch('/blog/hello')).text(), 'app page');
		assert.equal(
			await (
				await app.fetch('/blog/hello', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin' } })
			).text(),
			'file post page',
		);
		const warnings = warn.mock.calls.map(([warning]) => String(warning));
		assert.equal(warnings.length, 2);
		assert.ok(warnings[0]!.includes('GET /blog/:slug/comments'), warnings[0]);
		assert.ok(
			warnings[0]!.includes(path.join(app.rootDir, 'src', 'pages', 'blog', '[slug]', 'comments.api.ts')),
			warnings[0],
		);
		assert.ok(warnings[1]!.includes('GET /blog/:slug and the endpoint file'), warnings[1]);
	});
	describe('a view a handler renders that fails', () => {
		const secret = 'connect ECONNREFUSED postgres://admin:SECRET@db:5432';
		const failWith = (error: unknown) =>
			eco.page({
				integration: 'string',
				render: () => {
					throw error;
				},
			});
		const createApp = (error: unknown, errorHandler?: ErrorHandler) =>
			createEndpointApp(
				{},
				{
					errorHandler,
					apiHandlers: [
						{ path: '/report', method: 'GET', handler: (ctx) => ctx.render(failWith(error)) },
						{ path: '/part', method: 'GET', handler: (ctx) => ctx.renderPartial(failWith(error), {}) },
						{
							path: '/missing-view',
							method: 'GET',
							handler: (ctx) => ctx.render(createViewReference('/nowhere/SECRET.string.ts', 'string')),
						},
					],
				},
			);

		test.each(['/report', '/missing-view'])(
			'answers %s with the 500 page, keeps the reason from the visitor and logs it',
			async (url) => {
				vi.stubEnv('NODE_ENV', 'production');
				const logged = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
				const app = await createApp(new Error(secret));

				const response = await app.fetch(url);
				const html = await response.text();

				assert.equal(response.status, 500);
				assert.match(response.headers.get('Content-Type') ?? '', /^text\/html/u);
				expect(html).toContain('Something went wrong');
				expect(html).not.toContain('SECRET');
				expect(logged.mock.calls.flat().join('\n')).toContain('SECRET');
			},
		);

		test('shows the reason in development', async () => {
			vi.stubEnv('NODE_ENV', 'development');
			vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const app = await createApp(new Error(secret));

			expect(await (await app.fetch('/report')).text()).toContain(secret);
		});

		test('gives app.onError an error whose message no HttpError handler sends on', async () => {
			const failure = new Error(secret);
			const errorHandler = vi.fn<ErrorHandler>(() => new Response('handled', { status: 500 }));
			const app = await createApp(failure, errorHandler);

			assert.equal(await (await app.fetch('/report')).text(), 'handled');
			const error = errorHandler.mock.calls[0]?.[0];
			expect(error).not.toBeInstanceOf(HttpError);
			expect(error).toMatchObject({ cause: failure });
		});

		test('answers an HttpError the view threw with its status and message', async () => {
			const app = await createApp(HttpError.NotFound('No report'));

			const response = await app.fetch('/report');

			assert.equal(response.status, 404);
			assert.deepEqual(await response.json(), { error: 'No report', status: 404 });
		});

		test('answers a failed partial with a 500 error fragment, no document', async () => {
			vi.stubEnv('NODE_ENV', 'production');
			vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const app = await createApp(new Error(secret));

			const response = await app.fetch('/part');
			const body = await response.text();

			assert.equal(response.status, 500);
			assert.match(response.headers.get('Content-Type') ?? '', /^text\/html/u);
			expect(body).toContain('role="alert"');
			expect(body).not.toMatch(/<html|SECRET/);
		});
	});

	test('serves the fixed module after a dev save repairs a syntax error', async () => {
		const errorHandler = vi.fn<ErrorHandler>(() => new Response('load error', { status: 500 }));
		const app = await createEndpointApp(
			{ 'health.api.ts': `export const GET = defineGet({ handler: () => new Response('ok') ` },
			{ errorHandler },
		);

		assert.equal((await app.fetch('/health')).status, 500);
		assert.equal(errorHandler.mock.calls.length, 1);

		const endpoint = path.join(app.rootDir, 'src', 'pages', 'health.api.ts');
		fs.writeFileSync(
			endpoint,
			`import { defineGet } from ${helpersPath};
			export const GET = defineGet({ handler: () => new Response('fixed') });`,
		);
		app.appConfig.appRuntime!.devServerGraph!.markDirty([endpoint]);

		const fixed = await app.fetch('/health');
		assert.equal(fixed.status, 200);
		assert.equal(await fixed.text(), 'fixed');
	});

	test('answers an app.static route before an endpoint file on the same pathname', async () => {
		const staticPage = eco.page({ integration: 'string', render: () => '<p>static about</p>' });
		const app = await createEndpointApp(
			{
				'about.api.ts': `import { defineGet } from ${helpersPath};
					export const GET = defineGet({ handler: () => new Response('endpoint about') });`,
			},
			{ staticRoutes: [{ path: '/about', loader: async () => ({ default: staticPage }) }] },
		);

		const response = await app.fetch('/about/');

		assert.equal(response.status, 200);
		assert.ok((await response.text()).includes('<p>static about</p>'));
	});

	test('sends an error from a prewarmed endpoint to app.onError', async () => {
		const errorHandler = vi.fn<ErrorHandler>(() => new Response('handled', { status: 500 }));
		const app = await createEndpointApp({
			'health.api.ts': `import { defineGet } from ${helpersPath};
				export const GET = defineGet({ handler: () => { throw new Error('prewarm failure'); } });`,
		});

		await app.pipeline.renderDevPrewarmPath('/health', 'http://localhost', { errorHandler });

		assert.equal((errorHandler.mock.calls[0]?.[0] as Error | undefined)?.message, 'prewarm failure');
	});

	test('prewarms the Page path when the declared path leaves out its trailing slash', async () => {
		const render = vi.fn(() => '<p>about</p>');
		const aboutPage = eco.page({ integration: 'string', render });
		const app = await createEndpointApp(
			{},
			{ staticRoutes: [{ path: '/about', loader: async () => ({ default: aboutPage }) }] },
		);
		const redirect = await app.fetch('/about');
		assert.equal(redirect.status, 308);
		assert.equal(render.mock.calls.length, 0);

		await app.pipeline.renderDevPrewarmPath('/about', 'http://localhost', {});

		assert.equal(render.mock.calls.length, 1);
	});
});

describe('ServerRequestPipeline schema body limit', () => {
	test('answers HTTP 413 for a schema body over the configured maxRequestBodySize', async () => {
		const appConfig = await finalizeEcoPagesConfig({
			rootDir: createTempRoot('ecopages-body-limit'),
			maxRequestBodySize: 8,
		});
		const pipeline = new ServerRequestPipeline({ appConfig, runtime: appConfig.appRuntime!, watch: false });
		const apiHandlers: ApiHandler[] = [
			{
				path: '/api/notes',
				method: 'POST',
				schema: {
					body: { '~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } },
				},
				handler: () => new Response('stored'),
			},
		];
		await pipeline.initializeRouteHandling({ staticRoutes: [], apiHandlers });
		const post = (body: string) =>
			pipeline.handleSharedRequest(
				new Request('http://localhost/api/notes', {
					method: 'POST',
					headers: { 'Content-Type': 'text/plain', 'Sec-Fetch-Site': 'same-origin' },
					body,
				}),
				{ apiRoutes: compileApiRoutes(apiHandlers) },
			);

		assert.equal((await post('12345678')).status, 200);
		assert.equal((await post('123456789')).status, 413);
	});
});
