import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, vi } from 'vitest';
import { anyone, composeMiddleware, createGuard, createMiddleware } from '../middleware/create-middleware.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { eco } from '../eco/eco.ts';
import { testIntegration } from '../__fixtures__/test-integration.ts';
import { StringMarkupRenderer } from '../route-renderer/orchestration/string-markup-renderer.ts';
import { ProjectWatcher } from '../watchers/project-watcher.ts';
import { createApp } from './create-app.ts';
import { EcopagesApp } from './node/create-app.ts';
import type { RuntimeHost } from './node/runtime-host.ts';
import { parseCliArgs } from '../utils/parse-cli-args.ts';
import { attachDevServerGraph } from '../build/server/dev-server-graph.test-helpers.ts';
import { createDevHost } from '../dev.ts';
import { appLogger } from '../global/app-logger.ts';
import type { Middleware } from '../types/contracts.ts';
import { MemoryCacheStore } from '../page-cache/memory-cache-store.ts';

describe('createApp', () => {
	it('creates the Node host', async () => {
		await using app = await createApp({ appConfig: {} as never });
		expect(app).toBeInstanceOf(EcopagesApp);
		expect(typeof app.fetch).toBe('function');
	});

	it('serves the routes of a group at /, in both forms', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-root-group-')));
		try {
			await using app = await createApp({ userConfig: { rootDir } });
			app.group('/', (routes) =>
				routes.get('/', () => new Response('home')).get('/about', () => new Response('about')),
			);
			app.group({
				prefix: '/',
				routes: [
					{ path: '/', method: 'QUERY', handler: () => new Response('search home') },
					{ path: '/about', method: 'QUERY', handler: () => new Response('search about') },
				],
			});
			const request = async (method: string, pathname: string) =>
				(await app.fetch(new Request(`http://localhost:3000${pathname}`, { method }))).text();

			expect(await request('GET', '/')).toBe('home');
			expect(await request('GET', '/about')).toBe('about');
			expect(await request('QUERY', '/')).toBe('search home');
			expect(await request('QUERY', '/about')).toBe('search about');
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it.each([
		['without host arguments', []],
		['with --profile local', ['--profile', 'local']],
		['with --dev, --build and --port of its own', ['--dev', '--build', '--port', '1']],
	] as const)('answers an inline handler through app.fetch() on an unbuilt checkout %s', async (_case, hostArgs) => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-unbuilt-')));
		const previousArgv = process.argv;
		process.argv = [process.execPath, path.join(rootDir, 'host.ts'), ...hostArgs];
		try {
			await using app = await createApp({ userConfig: { rootDir } });
			app.get('/api/health', () => Response.json({ ok: true }));

			const response = await app.fetch(new Request('http://localhost:3000/api/health'));

			expect(response.status).toBe(200);
			expect(await response.json()).toEqual({ ok: true });
		} finally {
			process.argv = previousArgv;
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it("runs a group's middleware for a path that a longer pattern with only params also matches", async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-guarded-group-')));
		try {
			await using app = await createApp({ userConfig: { rootDir } });
			app.get('/:org/:project/:issue', ({ params }) => new Response(`issue ${params.issue}`));
			app.group('/admin', (routes) => routes.get('/*', () => new Response('admin file')), {
				middleware: [
					async ({ request }, next) =>
						request.headers.has('authorization') ? await next() : new Response('refused', { status: 401 }),
				],
			});
			const get = (pathname: string, headers?: HeadersInit) =>
				app.fetch(new Request(`http://localhost:3000${pathname}`, { headers }));

			const refused = await get('/admin/files/7');
			expect(refused.status).toBe(401);
			expect(await refused.text()).toBe('refused');
			expect(await (await get('/admin/files/7', { authorization: 'token' })).text()).toBe('admin file');
			expect(await (await get('/acme/site/7')).text()).toBe('issue 7');
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('warns once when a route without middleware takes a URL from a guarded wildcard', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-lost-guard-')));
		const guard: Middleware = async () => new Response('refused', { status: 401 });
		const open = () => new Response('open');
		try {
			await using app = await createApp({ userConfig: { rootDir } });
			app.get('/admin', open);
			app.post('/admin', open);
			app.group('/admin', (routes) => routes.get('/*', open), { middleware: [guard] });
			app.get('/account', open, { middleware: [guard] }).get('/account/*', open, { middleware: [guard] });
			app.get('/files', open).get('/files/*', open);
			app.get('/help', open, { middleware: [] }).get('/help/*', open, { middleware: [guard] });
			app.group('/reports', (routes) =>
				routes.get('/', open, { middleware: [anyone] }).get('/[...path]', open, { middleware: [guard] }),
			);

			expect(await (await app.fetch(new Request('http://localhost:3000/admin'))).text()).toBe('open');
			await app.fetch(new Request('http://localhost:3000/admin'));

			expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
				expect.stringMatching(/GET \/admin has no middleware.*GET \/admin\/\*.*`anyone`/u),
				expect.stringMatching(/GET \/help has no middleware.*GET \/help\/\*.*`anyone`/u),
			]);
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('warns when a route with middleware but no guard takes a URL from a guarded wildcard', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-lost-guard-')));
		const guard = createGuard(() => new Response('refused', { status: 401 }));
		const log = createMiddleware((_context, next) => next());
		const open = () => new Response('open');
		try {
			await using app = await createApp({ userConfig: { rootDir } });
			app.get('/admin', open, { middleware: [log] }).get('/admin/*', open, {
				middleware: [composeMiddleware(log, guard)],
			});
			app.get('/account', open, { middleware: [log, guard] }).get('/account/*', open, { middleware: [guard] });
			app.get('/help', open, { middleware: [log, anyone] }).get('/help/*', open, { middleware: [guard] });
			app.get('/docs', open).get('/docs/*', open, { middleware: [anyone] });
			app.get('/files', open, { middleware: [log] }).get('/files/*', open, { middleware: [log] });

			expect(await (await app.fetch(new Request('http://localhost:3000/admin'))).text()).toBe('open');

			expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
				expect.stringMatching(/GET \/admin has middleware but no guard.*guard of GET \/admin\/\*.*`anyone`/u),
			]);
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('serves a static build from source in preview serve-only mode, with no dist/server', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-serve-only-static-')));
		fs.mkdirSync(path.join(rootDir, 'dist/client'), { recursive: true });
		fs.writeFileSync(path.join(rootDir, 'dist/client/index.html'), '<h1>Static</h1>');
		vi.stubEnv('ECOPAGES_MODE', 'preview');
		vi.stubEnv('ECOPAGES_HOSTNAME', '127.0.0.1');
		vi.stubEnv('ECOPAGES_PORT', '0');
		const previousArgv = [...process.argv];
		process.argv = [...previousArgv, '--serve-only'];
		try {
			await using app = await createApp({ userConfig: { rootDir } });
			let origin: string | undefined;
			await app.start(({ origin: listening }) => {
				origin = listening;
			});
			assert.ok(origin);

			const response = await fetch(`${origin}/`);

			expect(response.status).toBe(200);
			expect(await response.text()).toContain('<h1>Static</h1>');
		} finally {
			process.argv = previousArgv;
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it.each([
		['build', 'a clean checkout', false],
		['build', 'a stale dist/server', true],
		['preview', 'a clean checkout', false],
		['preview', 'a stale dist/server', true],
	])('runs %s from source on %s from the current Pages', { timeout: 60_000 }, async (mode, _case, stale) => {
		vi.stubEnv('NODE_ENV', 'production');
		vi.stubEnv('ECOPAGES_MODE', mode);
		vi.stubEnv('ECOPAGES_HOSTNAME', '127.0.0.1');
		vi.stubEnv('ECOPAGES_PORT', '0');
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-source-build-')));
		fs.mkdirSync(path.join(rootDir, 'src/pages'), { recursive: true });
		fs.writeFileSync(path.join(rootDir, 'src/pages/index.html'), '<h1>Current</h1>');
		if (stale) {
			fs.mkdirSync(path.join(rootDir, 'dist/server'), { recursive: true });
			fs.writeFileSync(path.join(rootDir, 'dist/server/stale.mjs'), "export default () => '<h1>Stale</h1>';\n");
			fs.writeFileSync(
				path.join(rootDir, 'dist/server/server-modules.json'),
				JSON.stringify({ version: 3, modules: { 'src/pages/index.html': 'stale.mjs' }, templates: {} }),
			);
		}
		try {
			await using app = await createApp({ userConfig: { rootDir } });
			let origin: string | undefined;
			await app.start(({ origin: listening }) => {
				origin = listening;
			});

			expect(fs.readFileSync(path.join(rootDir, 'dist/client/index.html'), 'utf8')).toContain('<h1>Current</h1>');
			expect(fs.existsSync(path.join(rootDir, 'dist/server'))).toBe(false);
			if (mode === 'preview') {
				assert.ok(origin);
				expect(await (await fetch(`${origin}/`)).text()).toContain('<h1>Current</h1>');
			}
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('serves a revalidating Page from the cache store passed to createApp', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-cache-store-')));
		fs.mkdirSync(path.join(rootDir, 'src/pages'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'src/pages/index.stored.ts'),
			[
				'export default Object.assign(() => `<p>rendered</p>`, {',
				'	config: { integration: "stored", identity: { id: "stored", file: "src/pages/index.stored.ts", integration: "stored", defaultPage: true } },',
				'	cache: { revalidate: 60 },',
				'});',
			].join('\n'),
		);
		class StoredRenderer extends StringMarkupRenderer {
			name = 'stored';
			override async getHtmlTemplate() {
				return ({ children }: { children?: unknown }) => `<html><body>${String(children ?? '')}</body></html>`;
			}
		}
		const stored = testIntegration({ name: 'stored', extensions: ['.stored.ts'], renderer: StoredRenderer });
		const store = new MemoryCacheStore();
		await store.set('/', {
			html: '<html>from the store</html>',
			createdAt: Date.now(),
			revalidateAfter: Date.now() + 60_000,
			tags: [],
			strategy: { revalidate: 60 },
		});
		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			integrations: [stored],
			cache: { enabled: true },
		});
		await attachDevServerGraph(appConfig);
		try {
			await using app = await createApp({ appConfig, cache: { store } });

			const response = await app.fetch(new Request('http://localhost:3000/'));

			expect(response.headers.get('x-cache')).toBe('HIT');
			expect(await response.text()).toBe('<html>from the store</html>');
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('fails a development app outside a dev server graph, naming ecopages dev', async () => {
		vi.stubEnv('ECOPAGES_MODE', 'dev');

		await expect(createApp({ userConfig: { rootDir: path.cwd() } })).rejects.toThrow(
			'Development runs from the dev server graph, which builds the server modules: run ecopages dev.',
		);
	});

	it('reaches every renderer with http://localhost:3001 when port 3000 is busy and dev falls back to port 3001', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-fallback-origin-')));
		const pagesDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(pagesDir, { recursive: true });
		fs.writeFileSync(
			path.join(pagesDir, 'index.first.ts'),
			[
				'export default Object.assign(',
				'	({ origin }: { origin: string }) => `<p id="first-origin">${origin}</p>`,',
				'	{',
				'		config: { integration: "first-renderer", identity: { id: "first", file: "src/pages/index.first.ts", integration: "first-renderer", defaultPage: true } },',
				'		props: async ({ runtimeOrigin }: { runtimeOrigin: string }) => ({',
				'			origin: runtimeOrigin,',
				'		}),',
				'	},',
				');',
			].join('\n'),
			'utf8',
		);

		vi.stubEnv('ECOPAGES_MODE', 'dev');
		vi.spyOn(ProjectWatcher.prototype, 'createWatcherSubscription').mockResolvedValue(undefined as never);

		class FirstRenderer extends StringMarkupRenderer {
			name = 'first-renderer';
			override async getHtmlTemplate() {
				return ({ children }: { children?: unknown }) =>
					`<!DOCTYPE html><html><body>${String(children ?? '')}</body></html>`;
			}
		}
		class SecondRenderer extends StringMarkupRenderer {
			name = 'second-renderer';
			override async getHtmlTemplate() {
				return ({ children }: { children?: unknown }) =>
					`<!DOCTYPE html><html><body>${String(children ?? '')}</body></html>`;
			}
		}
		const firstIntegration = testIntegration({
			name: 'first-renderer',
			extensions: ['.first.ts'],
			renderer: FirstRenderer,
		});
		const secondIntegration = testIntegration({
			name: 'second-renderer',
			extensions: ['.second.ts'],
			renderer: SecondRenderer,
		});
		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			integrations: [firstIntegration, secondIntegration],
		});
		await attachDevServerGraph(appConfig);
		const collision = Object.assign(new Error('listen EADDRINUSE: address already in use :::3000'), {
			code: 'EADDRINUSE',
		});
		const runtimeHost: RuntimeHost = {
			start: vi.fn(async (serveOptions) => {
				if (Number(serveOptions.port) === 3000) {
					throw collision;
				}
				return createServer();
			}),
			stop: vi.fn(async () => {}),
			getOrigin: vi.fn((_server, serveOptions) => {
				return `http://${serveOptions.hostname ?? 'localhost'}:${serveOptions.port}`;
			}),
		};

		const app = new EcopagesApp(
			{
				appConfig,
				cliArgs: parseCliArgs(),
				host: createDevHost(),
			},
			{ runtimeHost },
		);

		const explicitPage = eco.page<{ origin: string }>({
			integration: 'second-renderer',
			props: async ({ runtimeOrigin }) => ({
				origin: runtimeOrigin,
			}),
			render: ({ origin }) => `<p id="second-origin">${origin}</p>`,
		});
		app.static('/explicit', async () => ({ default: explicitPage }));

		try {
			await app.start();

			expect(requireAppRuntime(appConfig).origin).toBe('http://localhost:3001');

			const fsResponse = await app.fetch(new Request('http://localhost:3001/'));
			expect(fsResponse.status).toBe(200);
			expect(await fsResponse.text()).toContain('<p id="first-origin">http://localhost:3001</p>');

			const explicitResponse = await app.fetch(new Request('http://localhost:3001/explicit/'));
			expect(explicitResponse.status).toBe(200);
			expect(await explicitResponse.text()).toContain('<p id="second-origin">http://localhost:3001</p>');
		} finally {
			await app.stop();
			vi.unstubAllEnvs();
			vi.restoreAllMocks();
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});
});
