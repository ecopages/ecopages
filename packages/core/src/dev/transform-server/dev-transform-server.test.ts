import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { DEV_TRANSFORM_URL_PREFIX } from './dev-transform-url.ts';
import { DevTransformBundler } from './dev-transform-bundler.ts';
import { DevTransformServer } from './dev-transform-server.ts';
import { requireBuildQueue } from '../../build/runtime/build-queue.ts';
import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import { BuildInputDependencyIndex } from '../../build/cache/build-input-dependency-index.ts';
import { Processor } from '../../plugins/processor.ts';
import { ScopingProcessor } from '../../__fixtures__/stylesheets/scoping-processor.ts';
import { defineIntegration } from '../../plugins/define-integration.ts';
import type { IntegrationPlugin } from '../../plugins/integration-plugin.ts';
import { StringMarkupRenderer } from '../../route-renderer/orchestration/string-markup-renderer.ts';
import type { DevTransformBundleContributor } from './types.ts';
import { RolldownBuildAdapter } from '../../build/rolldown/rolldown-build-adapter.ts';
import { createServerBuildRequest } from '../../build/runtime/build-request-policy.ts';
import { assertBuildSucceeded } from '../../build/build-log.ts';

class KitaLikeRenderer extends StringMarkupRenderer {
	name = 'kita-like';
}

const tempRoots: string[] = [];

function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	vi.restoreAllMocks();
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe('DevTransformServer', () => {
	it.each([
		"export { default, count } from './data.json' with { type: 'json' };",
		"import data from './data.json' with { type: 'json' }; export default data;",
		"export const data = () => import('./data.json', { with: { type: 'json' } });",
	])('serves attributed JSON imports as JavaScript modules from %s', async (source) => {
		const rootDir = createTempRoot('dev-transform-json-attributes');
		const script = path.join(rootDir, 'src/example.script.ts');
		fileSystem.write(script, source);
		fileSystem.write(path.join(rootDir, 'src/data.json'), '{"count":1}');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const response = await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`));

		expect(response?.status).toBe(200);
		const code = await response!.text();
		const jsonUrl = /["']([^"']+data\.json\?v=[^"']+)["']/.exec(code)?.[1];
		expect(jsonUrl).toBeDefined();
		expect(code).not.toMatch(/\bwith\b/);
		const json = await server.tryHandleRequest(new Request(`http://localhost${jsonUrl}`));
		expect(json?.headers.get('Content-Type')).toBe('application/javascript');
	});

	it('serves versioned JSON imports with the browser build’s default and named exports', async () => {
		const rootDir = createTempRoot('dev-transform-json');
		const script = path.join(rootDir, 'src/example.script.ts');
		const data = path.join(rootDir, 'src/data.json');
		fileSystem.write(script, "export { default, count } from './data.json';");
		fileSystem.write(data, '{"count":1,"label":"before"}');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const index = new BuildInputDependencyIndex();
		const server = new DevTransformServer({
			appConfig: config,
			onModuleDependencies: (modulePath, dependencies) =>
				index.register({ consumer: 'entrypoint', key: modulePath }, [modulePath, ...dependencies]),
		});
		const get = (url: string) => server.tryHandleRequest(new Request(new URL(url, 'http://localhost')));
		const scriptUrl = server.registerModule(script);
		const readImport = async () => {
			const source = await (await get(scriptUrl))?.text();
			expect(source).toContain('/data.json?v=');
			return /["']([^"']+data\.json\?v=[^"']+)["']/.exec(source ?? '')![1]!;
		};
		const readJsonModule = async (url: string): Promise<unknown> => {
			const response = await get(url);
			expect(response?.status).toBe(200);
			expect(response?.headers.get('Content-Type')).toContain('javascript');
			const code = await response!.text();
			return import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(code)}`);
		};

		const before = await readImport();
		expect(await readJsonModule(before)).toMatchObject({ default: { count: 1, label: 'before' }, count: 1 });

		fileSystem.write(data, '{"count":2,"label":"after"}');
		expect(index.resolveKeys('entrypoint', data)).toContain(script);
		for (const entrypoint of index.resolveKeys('entrypoint', data)) server.invalidateSource(entrypoint);
		server.invalidateSource(data);

		const after = await readImport();
		expect(after).not.toBe(before);
		expect(await readJsonModule(after)).toMatchObject({ default: { count: 2, label: 'after' }, count: 2 });
	});

	it('serves a module with the new contents of a file its plugin inlined after that file changes', async () => {
		const rootDir = createTempRoot('dev-transform-watch-file');
		const sourcePath = path.join(rootDir, 'src', 'greeting.ts');
		const inlinedPath = path.join(rootDir, 'src', 'greeting.txt');
		fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
		fs.writeFileSync(sourcePath, 'export const greeting = GREETING;');
		fs.writeFileSync(inlinedPath, 'before');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const index = new BuildInputDependencyIndex();
		const server = new DevTransformServer({
			appConfig: config,
			contributors: [
				{
					ownsModule: () => true,
					getModulePlugins: async () => [
						{
							name: 'inline-greeting',
							setup(build) {
								build.transform({ filter: /greeting\.ts$/ }, (code) => {
									build.addWatchFile(inlinedPath);
									return code.replace(
										'GREETING',
										JSON.stringify(fs.readFileSync(inlinedPath, 'utf8')),
									);
								});
							},
						},
					],
				},
			],
			onModuleDependencies: (modulePath, dependencies) =>
				index.register({ consumer: 'entrypoint', key: modulePath }, [modulePath, ...dependencies]),
		});
		const outputUrl = server.registerModule(sourcePath);
		const request = async () =>
			(await server.tryHandleRequest(new Request(`http://localhost${outputUrl}`)))?.text();

		expect(await request()).toContain('"before"');
		fs.writeFileSync(inlinedPath, 'after');
		for (const modulePath of index.resolveKeys('entrypoint', inlinedPath)) server.invalidateSource(modulePath);

		expect(await request()).toContain('"after"');
	});

	it("serves a module with a Processor's new data once the plugin that resolved a module it inlined is marked stale", async () => {
		const rootDir = createTempRoot('dev-transform-plugin-data');
		const sourcePath = path.join(rootDir, 'src', 'posts.ts');
		const generatedPath = path.join(rootDir, '.eco', 'cache', 'posts.ts');
		fileSystem.write(sourcePath, "export { entries } from 'virtual:posts';");
		fileSystem.write(generatedPath, 'export const entries = ["first-post"];');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({
			appConfig: config,
			contributors: [
				{
					ownsModule: () => true,
					getModulePlugins: async () => [
						{
							name: 'app-posts',
							setup(build) {
								build.onResolve({ filter: /^virtual:posts$/ }, () => ({ path: generatedPath }));
							},
						},
					],
				},
			],
		});
		const outputUrl = server.registerModule(sourcePath);
		const request = async () =>
			(await server.tryHandleRequest(new Request(`http://localhost${outputUrl}`)))?.text();

		expect(await request()).not.toContain('created-post');
		fileSystem.write(generatedPath, 'export const entries = ["first-post", "created-post"];');
		server.markPluginModulesStale(['app-posts']);

		expect(await request()).toContain('created-post');
	});

	it.each([true, false])(
		'retries an edited source during compilation (watcher notified: %s)',
		async (notifyWatcher) => {
			const rootDir = createTempRoot('dev-transform-source-race');
			const sourcePath = path.join(rootDir, 'src', 'index.ts');
			fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
			fs.writeFileSync(sourcePath, 'export const value = "before";');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const outputUrl = server.registerModule(sourcePath);
			const started = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const transpile = vi
				.spyOn(DevTransformBundler.prototype, 'compileModule')
				.mockImplementation(async (_modulePath, _variant, version) => {
					const code = fs.readFileSync(sourcePath, 'utf8');
					started.resolve();
					await release.promise;
					return { code, contributor: undefined, inputs: [sourcePath], plugins: [], version };
				});

			const response = server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));
			await started.promise;
			fs.writeFileSync(sourcePath, 'export const value = "after";');
			if (notifyWatcher) {
				server.invalidateSource(sourcePath);
			}
			release.resolve();

			expect(await (await response)?.text()).toContain('"after"');
			const subsequent = await server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));
			expect(await subsequent?.text()).toContain('"after"');
			expect(transpile).toHaveBeenCalledTimes(2);
		},
	);

	it.each([true, false])(
		'does not report a failure of a source fixed during compilation (watcher notified: %s)',
		async (notifyWatcher) => {
			const rootDir = createTempRoot('dev-transform-stale-failure');
			const sourcePath = path.join(rootDir, 'src', 'index.ts');
			fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
			fs.writeFileSync(sourcePath, 'export const value = ;');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const onTransformError = vi.fn();
			const server = new DevTransformServer({ appConfig: config, onTransformError });
			const outputUrl = server.registerModule(sourcePath);
			const started = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			vi.spyOn(DevTransformBundler.prototype, 'compileModule').mockImplementation(async () => {
				const code = fs.readFileSync(sourcePath, 'utf8');
				if (code.includes('= ;')) {
					started.resolve();
					await release.promise;
					throw new Error('broken build');
				}
				return { code, inputs: [sourcePath], plugins: [] };
			});

			const response = server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));
			await started.promise;
			fs.writeFileSync(sourcePath, 'export const value = "fixed";');
			if (notifyWatcher) {
				server.invalidateSource(sourcePath);
			}
			release.resolve();

			const settled = await response;
			expect(settled?.status).toBe(200);
			expect(await settled?.text()).toContain('"fixed"');
			expect(onTransformError).not.toHaveBeenCalled();
			expect(server.getFailureMessages()).toEqual([]);
		},
	);

	it.each(['source', 'all'] as const)(
		'serializes concurrent requests across %s invalidation with unchanged bytes',
		async (scope) => {
			const rootDir = createTempRoot('dev-transform-concurrent-invalidation');
			const sourcePath = path.join(rootDir, 'src', 'index.ts');
			fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
			fs.writeFileSync(sourcePath, 'export const value = true;');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const outputUrl = server.registerModule(sourcePath);
			const started = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			let attempts = 0;
			let active = 0;
			let maxActive = 0;
			const transpile = vi.spyOn(DevTransformBundler.prototype, 'compileModule').mockImplementation(async () => {
				const attempt = ++attempts;
				maxActive = Math.max(maxActive, ++active);
				try {
					started.resolve();
					await release.promise;
					return { code: `export const attempt = ${attempt};`, inputs: [sourcePath], plugins: [] };
				} finally {
					active--;
				}
			});

			const first = server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));
			await started.promise;
			if (scope === 'source') {
				server.invalidateSource(sourcePath);
			} else {
				server.invalidateAll();
			}
			const second = server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));
			const callsBeforeRelease = transpile.mock.calls.length;
			release.resolve();
			const responses = await Promise.all([first, second]);

			expect(callsBeforeRelease).toBe(1);
			expect(maxActive).toBe(1);
			expect(transpile).toHaveBeenCalledTimes(2);
			for (const response of responses) {
				expect(response?.status).toBe(200);
				expect(await response?.text()).toContain('attempt = 2');
			}
			const cached = await server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));
			expect(await cached?.text()).toContain('attempt = 2');
			expect(transpile).toHaveBeenCalledTimes(2);
		},
	);

	it('answers a vendor request with 304 when If-None-Match carries its ETag', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-etag');
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ name: 'vendor-etag-app', type: 'module' }),
		);
		const packageDir = path.join(rootDir, 'node_modules', 'fixture-lib');
		fs.mkdirSync(packageDir, { recursive: true });
		fs.writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'fixture-lib', version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		fs.writeFileSync(path.join(packageDir, 'index.js'), 'export const release = 1;');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const sourcePath = path.join(config.absolutePaths.srcDir, 'vendor-consumer.ts');
		fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
		fs.writeFileSync(sourcePath, "import { release } from 'fixture-lib';\nexport { release };\n");
		const moduleUrl = server.registerModule(sourcePath);
		const consumer = await server.tryHandleRequest(new Request(`http://localhost${moduleUrl}`));
		const consumerCode = await consumer?.text();
		const vendorUrl = consumerCode?.match(/['"](\/assets\/vendors\/[^'"]+)['"]/u)?.[1];
		expect(vendorUrl).toBeTruthy();

		const first = await server.tryHandleRequest(new Request(`http://localhost${vendorUrl}`));
		const etag = first?.headers.get('ETag');
		expect(etag).toBeTruthy();
		expect(fs.existsSync(path.join(config.absolutePaths.distDir, vendorUrl!.slice('/'.length)))).toBe(false);

		const revalidated = await server.tryHandleRequest(
			new Request(`http://localhost${vendorUrl}`, { headers: { 'If-None-Match': `${etag}` } }),
		);
		expect(revalidated?.status).toBe(304);
	});

	it('serves no module a symlink in srcDir points to outside the workspace, and one inside it', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-src-symlink')));
		const outside = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-src-symlink-outside')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		fileSystem.write(path.join(outside, 'secret.ts'), "export const secret = 'outside';\n");
		fileSystem.write(path.join(rootDir, 'shared/inside.ts'), "export const inside = 'app';\n");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
		fs.symlinkSync(path.join(outside, 'secret.ts'), path.join(config.absolutePaths.srcDir, 'leak.ts'));
		fs.symlinkSync(path.join(rootDir, 'shared/inside.ts'), path.join(config.absolutePaths.srcDir, 'inside.ts'));
		const server = new DevTransformServer({ appConfig: config });
		const get = (url: string) => server.tryHandleRequest(new Request(`http://localhost${url}`));

		expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/leak.js`)).toBeNull();
		expect((await get(`${DEV_TRANSFORM_URL_PREFIX}/inside.js`))?.status).toBe(200);
	});

	it('stops serving a link once it points outside the workspace, though its URL was served before', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-retargeted-link')));
		const outside = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-retargeted-link-outside')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		fileSystem.write(path.join(rootDir, 'shared/tokens.ts'), "export const tokens = 'app';\n");
		fileSystem.write(path.join(outside, 'secret.ts'), "export const secret = 'outside';\n");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const link = path.join(config.absolutePaths.srcDir, 'tokens.ts');
		fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
		fs.symlinkSync(path.join(rootDir, 'shared/tokens.ts'), link);
		const server = new DevTransformServer({ appConfig: config });
		const get = () => server.tryHandleRequest(new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/tokens.js`));
		expect((await get())?.status).toBe(200);

		fs.rmSync(link);
		fs.symlinkSync(path.join(outside, 'secret.ts'), link);
		server.invalidateSource(link);
		const response = await get();

		expect(response?.status).toBe(404);
		const body = (await response?.text()) ?? '';
		expect(body).toContain('/src/tokens.ts');
		expect(body).not.toContain(outside);
		expect(body).not.toContain('secret');
	});

	it('never opens a denied file that a served module imports, to compile, hash or version it', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-import')));
		const outside = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-import-outside')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		const secret = path.join(outside, 'secret.ts');
		fileSystem.write(secret, "export const secret = 'outside';\n");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const page = path.join(config.absolutePaths.srcDir, 'page.script.ts');
		fileSystem.write(page, "import { secret } from './leak.ts';\nexport const page = secret;\n");
		fs.symlinkSync(secret, path.join(config.absolutePaths.srcDir, 'leak.ts'));
		const server = new DevTransformServer({ appConfig: config });
		const opened: string[] = [];
		const record = (file: string) => {
			if (fs.existsSync(file) && fs.realpathSync(file) === secret) opened.push(file);
		};
		for (const method of ['hash', 'readFileSync', 'readFile', 'readFileAsBuffer'] as const) {
			const original = fileSystem[method].bind(fileSystem) as (file: string) => unknown;
			vi.spyOn(fileSystem, method).mockImplementation(((file: string) => {
				record(file);
				return original(file);
			}) as never);
		}

		const response = await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(page)}`));
		const leak = await server.tryHandleRequest(new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/leak.js`));

		expect(response?.status).toBe(200);
		expect(leak?.status ?? 404).toBe(404);
		expect(opened).toEqual([]);
	});

	it('never opens a denied barrel a tsconfig alias names, to resolve it or to discover its Components', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-barrel')));
		const outside = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-barrel-outside')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		fileSystem.write(path.join(outside, 'package.json'), '{"name":"outside-kit"}');
		fileSystem.write(path.join(outside, 'lib/index.ts'), "export * from './real';\n");
		fileSystem.write(path.join(outside, 'lib/real.ts'), "export const Badge = 'outside';\n");
		fileSystem.write(
			path.join(rootDir, 'tsconfig.json'),
			JSON.stringify({
				compilerOptions: { baseUrl: '.', paths: { '@leak/*': [`${path.relative(rootDir, outside)}/*`] } },
			}),
		);
		const kitaLike = defineIntegration({
			name: 'kita-like',
			extensions: ['.kita.tsx'],
			jsxImportSource: 'kita-lib',
			renderer: KitaLikeRenderer,
		});
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [kitaLike()] });
		const card = path.join(config.absolutePaths.srcDir, 'card.kita.tsx');
		fileSystem.write(
			card,
			[
				"import { Badge } from '@leak/lib';",
				'export const Card = eco.component({ render: () => Badge });',
				'export default Card;',
			].join('\n'),
		);
		const server = new DevTransformServer({ appConfig: config });
		const opened: string[] = [];
		for (const method of ['hash', 'readFileSync', 'readFile', 'readFileAsBuffer'] as const) {
			const original = fileSystem[method].bind(fileSystem) as (file: string) => unknown;
			vi.spyOn(fileSystem, method).mockImplementation(((file: string) => {
				if (fs.existsSync(file) && fs.realpathSync(file).startsWith(`${outside}/lib/`)) opened.push(file);
				return original(file);
			}) as never);
		}

		const response = await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(card)}`));
		expect(await response?.text()).toContain(`${outside}/lib/index.ts`);

		expect(opened).toEqual([]);
	});

	it('serves no file of an installed package a symlink in srcDir reaches, unless its browser graph did', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-src-link-into-package')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		const packageDir = path.join(rootDir, 'node_modules/.pnpm/acme@1.0.0/node_modules/acme');
		fileSystem.write(path.join(packageDir, 'package.json'), '{"name":"acme","version":"1.0.0"}');
		fileSystem.write(path.join(packageDir, 'unused.ts'), "export const unused = 'package';\n");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
		fs.symlinkSync(path.join(packageDir, 'unused.ts'), path.join(config.absolutePaths.srcDir, 'unused.ts'));
		const server = new DevTransformServer({ appConfig: config });
		const get = (url: string) => server.tryHandleRequest(new Request(`http://localhost${url}`));

		expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/unused.js`)).toBeNull();
		expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/@fs/${packageDir.replace(/^\//u, '')}/unused.js`)).toBeNull();
	});

	it('serves a module a symlink in srcDir points to in another folder of the workspace', async () => {
		const workspace = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-workspace-symlink')));
		fileSystem.write(path.join(workspace, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
		fileSystem.write(path.join(workspace, 'shared/tokens.ts'), "export const tokens = 'shared';\n");
		const rootDir = path.join(workspace, 'apps/site');
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"site","private":true}');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
		fs.symlinkSync(path.join(workspace, 'shared/tokens.ts'), path.join(config.absolutePaths.srcDir, 'tokens.ts'));
		const server = new DevTransformServer({ appConfig: config });

		const response = await server.tryHandleRequest(
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/tokens.js`),
		);

		expect(response?.status).toBe(200);
	});

	describe("with srcDir '.', where the app root's node_modules lies inside srcDir", () => {
		async function rootSourceApp() {
			const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-root-src')));
			fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
			const packageDir = path.join(rootDir, 'node_modules/acme');
			fileSystem.write(path.join(packageDir, 'package.json'), '{"name":"acme","version":"1.0.0"}');
			const packageFile = path.join(packageDir, 'widget.ts');
			fileSystem.write(packageFile, "export const widget = 'acme';\n");
			fileSystem.write(path.join(rootDir, 'pages/index.ts'), "export const page = 'home';\n");
			fileSystem.write(path.join(rootDir, 'secret.json'), '{"token":"root-secret"}');
			fileSystem.write(path.join(rootDir, '.env.local'), 'TOKEN=root-secret\n');
			const config = await finalizeEcoPagesConfig({ rootDir, srcDir: '.', integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const get = (url: string) => server.tryHandleRequest(new Request(`http://localhost${url}`));
			return { config, server, get, packageFile };
		}

		it('denies a file of an installed package that no browser graph reached', async () => {
			const { get, packageFile } = await rootSourceApp();

			expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/node_modules/acme/widget.js`)).toBeNull();
			expect(
				await get(
					`${DEV_TRANSFORM_URL_PREFIX}/@fs/${packageFile.replace(/^\//u, '').replace(/\.ts$/u, '.js')}`,
				),
			).toBeNull();
		});

		it('serves that file once registered as the entrypoint of a package this process compiled', async () => {
			const { config, server, get, packageFile } = await rootSourceApp();
			config.appRuntime!.sourceKeys.key(packageFile);

			const response = await get(server.registerModule(packageFile));

			expect(response?.status).toBe(200);
			expect(await response!.text()).toContain('const widget = "acme"');
		});

		it('serves an app module under the root', async () => {
			const { get } = await rootSourceApp();

			expect((await get(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.js`))?.status).toBe(200);
		});

		it('serves a JSON file at the root, package.json included, as Vite serves the files of its root', async () => {
			const { get } = await rootSourceApp();

			const json = await get(`${DEV_TRANSFORM_URL_PREFIX}/secret.json`);
			expect(json?.status).toBe(200);
			expect(await json!.text()).toContain('root-secret');
			expect((await get(`${DEV_TRANSFORM_URL_PREFIX}/package.json`))?.status).toBe(200);
		});

		it('refuses the files Vite denies by default, whatever their extension', async () => {
			const { config, get } = await rootSourceApp();
			const { rootDir } = config;
			fileSystem.write(path.join(rootDir, 'server.pem'), '-----BEGIN PRIVATE KEY-----\n');
			fileSystem.write(path.join(rootDir, '.git/config'), '[core]\n');
			fileSystem.write(path.join(rootDir, '.git/hooks/pre-commit.js'), "export const hook = 'git';\n");
			fileSystem.write(path.join(rootDir, '.env.production.json'), '{"token":"env-secret"}');

			for (const file of [
				'.env.local',
				'server.pem',
				'.git/config',
				'.git/hooks/pre-commit.js',
				'.env.production.json',
			]) {
				const response = await get(`${DEV_TRANSFORM_URL_PREFIX}/${file}`);
				expect(response, file).toBeNull();
			}
		});
	});

	describe('a linked package outside the app, keyed by a server compile', () => {
		async function linkedPackageApp(options: { workspaceMarker: boolean }) {
			const parent = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-linked-package')));
			if (options.workspaceMarker) {
				fileSystem.write(path.join(parent, 'pnpm-workspace.yaml'), "packages:\n  - 'app'\n  - 'ui'\n");
			}
			const uiDir = path.join(parent, 'ui');
			fileSystem.write(path.join(uiDir, 'package.json'), '{"name":"ui","version":"1.0.0"}');
			fileSystem.write(path.join(uiDir, 'island.ts'), "export const island = 'ui';\n");
			const rootDir = path.join(parent, 'app');
			fileSystem.write(
				path.join(rootDir, 'package.json'),
				JSON.stringify({ name: 'app', private: true, dependencies: { ui: 'link:../ui' } }),
			);
			fs.mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
			fs.symlinkSync(uiDir, path.join(rootDir, 'node_modules/ui'));
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const island = path.join(rootDir, 'node_modules/ui/island.ts');
			config.appRuntime!.sourceKeys.key(island);
			expect(Object.values(config.appRuntime!.sourceKeys.packageFolders())).toContain(uiDir);
			return { server: new DevTransformServer({ appConfig: config }), island };
		}

		it('refuses to register its module in an app with no workspace marker', async () => {
			const { server, island } = await linkedPackageApp({ workspaceMarker: false });

			expect(() => server.registerModule(island)).toThrow('[dev-transform]');
		});

		it('registers and serves its module when a workspace marker above both holds it', async () => {
			const { server, island } = await linkedPackageApp({ workspaceMarker: true });

			const response = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(island)}`),
			);

			expect(response?.status).toBe(200);
		});
	});

	describe('a module of an installed package', () => {
		async function installedPackageApp() {
			const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-installed-package')));
			const packageDir = path.join(rootDir, 'node_modules/@acme/shop');
			fileSystem.write(
				path.join(packageDir, 'package.json'),
				JSON.stringify({ name: '@acme/shop', version: '2.0.0' }),
			);
			const view = path.join(packageDir, 'cart.ts');
			fileSystem.write(view, "import { label } from './label.ts';\nexport const cart = label;\n");
			fileSystem.write(path.join(packageDir, 'label.ts'), "export const label = 'cart';\n");
			fileSystem.write(path.join(packageDir, 'private.json'), '{"token":"secret"}');
			fileSystem.write(path.join(packageDir, 'unused.ts'), "export const unused = 'private';\n");
			const outside = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-outside')));
			fileSystem.write(path.join(outside, 'secret.ts'), "export const secret = 'outside';\n");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			config.appRuntime!.sourceKeys.key(view);
			const server = new DevTransformServer({ appConfig: config });
			const get = (url: string) => server.tryHandleRequest(new Request(`http://localhost${url}`));
			const fsUrl = (file: string) =>
				`${DEV_TRANSFORM_URL_PREFIX}/@fs/${file.replace(/^\//, '').replace(/\.ts$/, '.js')}`;
			return { rootDir, packageDir, view, outside, config, server, get, fsUrl };
		}

		it('serves a registered view of a package the process compiled, and the modules it imports', async () => {
			const { server, view, get } = await installedPackageApp();

			const response = await get(server.registerModule(view));
			expect(response?.status).toBe(200);
			const labelUrl = /["']([^"']+label\.js[^"']*)["']/.exec(await response!.text())?.[1];
			expect(labelUrl).toBeDefined();
			expect(await (await get(labelUrl!))!.text()).toContain('const label = "cart"');
		});

		it('serves the .mjs, .mts and .cjs modules a registered view of the package imports, by distinct URLs', async () => {
			const { server, packageDir, get } = await installedPackageApp();
			const view = path.join(packageDir, 'totals.ts');
			fileSystem.write(
				view,
				[
					"import { amount as currency } from './amount.mjs';",
					"import { amount as units } from './amount.mts';",
					"import legacy from './legacy.cjs';",
					'export const totals = [currency, units, legacy];',
				].join('\n'),
			);
			fileSystem.write(path.join(packageDir, 'amount.mjs'), "export const amount = 'eur';\n");
			fileSystem.write(path.join(packageDir, 'amount.mts'), "export const amount: string = 'kg';\n");
			fileSystem.write(path.join(packageDir, 'legacy.cjs'), "module.exports = 'from-cjs';\n");

			const code = await (await get(server.registerModule(view)))!.text();
			const importUrls = [...code.matchAll(/from\s*["']([^"']+)["']/gu)].map((match) => match[1]!);
			const fetched = await Promise.all(
				['amount.mjs', 'amount.mts', 'legacy.cjs'].map(async (file) => {
					const url = importUrls.find((importUrl) => importUrl.includes(`/${file}`));
					const response = url === undefined ? undefined : await get(url);
					return `${file} ${response?.status} ${await response?.text()}`;
				}),
			);

			expect(fetched[0]).toMatch(/^amount\.mjs 200 .*const amount = "eur"/su);
			expect(fetched[1]).toMatch(/^amount\.mts 200 .*const amount = "kg"/su);
			expect(fetched[2]).toMatch(/^legacy\.cjs 200 .*from-cjs/su);
		});

		it('serves no file of the package that no registered module imports', async () => {
			const { server, view, packageDir, get, fsUrl } = await installedPackageApp();
			await get(server.registerModule(view));

			expect(
				await get(
					`${DEV_TRANSFORM_URL_PREFIX}/@fs/${path.join(packageDir, 'private.json').replace(/^\//u, '')}`,
				),
			).toBeNull();
			expect(await get(fsUrl(path.join(packageDir, 'unused.ts')))).toBeNull();
		});

		it('serves no file a symlink in the package points to outside it', async () => {
			const { server, view, packageDir, outside, get, fsUrl } = await installedPackageApp();
			await get(server.registerModule(view));
			fs.symlinkSync(path.join(outside, 'secret.ts'), path.join(packageDir, 'label-link.ts'));

			expect(await get(fsUrl(path.join(packageDir, 'label-link.ts')))).toBeNull();
			expect(await get(fsUrl(path.join(outside, 'secret.ts')))).toBeNull();
		});

		it('refuses to register a file of a package the process never compiled', async () => {
			const { server, rootDir } = await installedPackageApp();
			const other = path.join(rootDir, 'node_modules/other/index.ts');
			fileSystem.write(
				path.join(rootDir, 'node_modules/other/package.json'),
				'{"name":"other","version":"1.0.0"}',
			);
			fileSystem.write(other, 'export const other = 1;\n');

			expect(() => server.registerModule(other)).toThrow('[dev-transform]');
		});
	});

	it('registerModule returns a stable dev-transform URL', async () => {
		const rootDir = createTempRoot('dev-transform-server-register');
		const config = await finalizeEcoPagesConfig({ rootDir });
		const server = new DevTransformServer({ appConfig: config });
		const sourcePath = path.join(config.absolutePaths.srcDir, 'pages', 'index.tsx');

		const firstUrl = server.registerModule(sourcePath);
		const secondUrl = server.registerModule(sourcePath);

		expect(firstUrl).toBe(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.js`);
		expect(secondUrl).toBe(firstUrl);
		expect(server.getRegisteredSourcePath(firstUrl)).toBe(path.resolve(sourcePath));
	});

	it('reset clears registered modules', async () => {
		const rootDir = createTempRoot('dev-transform-server-reset');
		const config = await finalizeEcoPagesConfig({ rootDir });
		const server = new DevTransformServer({ appConfig: config });
		const sourcePath = path.join(config.absolutePaths.srcDir, 'pages', 'about.tsx');
		const outputUrl = server.registerModule(sourcePath);

		server.reset();

		expect(server.getRegisteredSourcePath(outputUrl)).toBeUndefined();
		expect(server.getWatchedModules().size).toBe(0);
	});

	it('tryHandleRequest returns null for unknown module URLs', async () => {
		const rootDir = createTempRoot('dev-transform-server-unknown');
		const config = await finalizeEcoPagesConfig({ rootDir });
		const server = new DevTransformServer({ appConfig: config });

		const response = await server.tryHandleRequest(
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/missing.js`),
		);

		expect(response).toBeNull();
	});

	it('materializes registered modules on request', async () => {
		const rootDir = createTempRoot('dev-transform-server-materialize');
		const srcDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(srcDir, { recursive: true });
		const entrypointPath = path.join(srcDir, 'index.tsx');
		fs.writeFileSync(entrypointPath, 'export const page = true;\n', 'utf8');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });

		const outputUrl = server.registerModule(entrypointPath);
		const response = await server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));

		expect(response?.ok).toBe(true);
		expect(await response?.text()).toContain('page');
	});

	it('materializes unregistered page URLs requested during client navigation', async () => {
		const rootDir = createTempRoot('dev-transform-server-lazy-register');
		const srcDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(srcDir, { recursive: true });
		const entrypointPath = path.join(srcDir, 'index.tsx');
		fs.writeFileSync(entrypointPath, 'export const home = true;\n', 'utf8');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });

		const response = await server.tryHandleRequest(
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/pages/index.js`),
		);

		expect(response?.status).toBe(200);
		expect(response?.headers.get('Content-Type')).toContain('javascript');
		expect(await response!.text()).toContain('home');
		expect(server.getRegisteredSourcePath(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.js`)).toBe(
			path.resolve(entrypointPath),
		);
	});

	it('serves sibling modules referenced by rewritten dynamic imports', async () => {
		const rootDir = createTempRoot('dev-transform-server-chunks');
		const srcDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(srcDir, { recursive: true });
		fs.writeFileSync(path.join(srcDir, 'lazy-part.ts'), "export const lazyValue = 'chunked';\n", 'utf8');
		const entrypointPath = path.join(srcDir, 'index.tsx');
		fs.writeFileSync(
			entrypointPath,
			"export async function loadLazy() {\n  const mod = await import('./lazy-part.ts');\n  return mod.lazyValue;\n}\n",
			'utf8',
		);

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const outputUrl = server.registerModule(entrypointPath);
		const entryResponse = await server.tryHandleRequest(new Request(`http://localhost${outputUrl}`));

		expect(entryResponse?.ok).toBe(true);
		const entryCode = await entryResponse!.text();
		expect(entryCode).toMatch(new RegExp(`${DEV_TRANSFORM_URL_PREFIX}/pages/lazy-part\\.js\\?v=[0-9a-f]+`));

		const chunkResponse = await server.tryHandleRequest(
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/pages/lazy-part.js`),
		);
		expect(chunkResponse?.status).toBe(200);
		expect(await chunkResponse!.text()).toContain('chunked');
	});

	it('materializes imported stylesheets as default-exported CSS strings', async () => {
		const rootDir = createTempRoot('dev-transform-server-css');
		const componentsDir = path.join(rootDir, 'src', 'components');
		fs.mkdirSync(componentsDir, { recursive: true });
		const cssPath = path.join(componentsDir, 'widget.css');
		fs.writeFileSync(cssPath, ':host { color: tomato; }\n', 'utf8');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });

		const response = await server.tryHandleRequest(
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/components/widget.css`),
		);

		expect(response?.status).toBe(200);
		expect(await response!.text()).toContain('export default ":host { color: tomato; }\\n"');
	});
	it.each([
		{ declared: true, expected: 'export default ".card { color: red; }\\n/* scss */";\n' },
		{ declared: false, expected: undefined },
	])(
		'serves a .scss import only when the stylesheet Processor declares it (declared: $declared)',
		async ({ declared, expected }) => {
			class ScssProcessor extends Processor {
				async setup(): Promise<void> {}

				override async transformStylesheet(css: string): Promise<{ css: string }> {
					return { css: `${css}/* scss */` };
				}
			}
			const rootDir = createTempRoot('dev-transform-server-scss');
			const scssPath = path.join(rootDir, 'src', 'components', 'card.scss');
			fs.mkdirSync(path.dirname(scssPath), { recursive: true });
			fs.writeFileSync(scssPath, '.card { color: red; }\n');
			const config = await finalizeEcoPagesConfig({
				rootDir,
				integrations: [],
				processors: declared
					? [
							new ScssProcessor({
								name: 'scss',
								capabilities: [{ kind: 'stylesheet', extensions: ['*.scss'] }],
							}),
						]
					: [],
			});
			const server = new DevTransformServer({ appConfig: config });

			const response = await server.tryHandleRequest(
				new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/components/card.scss`),
			);

			expect(await response?.text()).toBe(expected);
		},
	);

	describe('a CSS Module', () => {
		async function createModuleServer(css: string) {
			const rootDir = createTempRoot('dev-transform-server-css-module');
			const cssPath = path.join(rootDir, 'src', 'components', 'card.module.css');
			fs.mkdirSync(path.dirname(cssPath), { recursive: true });
			fs.writeFileSync(cssPath, css);
			const processor = new ScopingProcessor();
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
			processor.setContext(config);
			const errors: string[] = [];
			const server = new DevTransformServer({
				appConfig: config,
				onTransformError: (message) => errors.push(message),
			});
			const url = server.registerModule(cssPath);
			const request = async () => {
				const response = await server.tryHandleRequest(new Request(`http://localhost${url}`));
				return { status: response?.status, code: await response?.text() };
			};
			const save = (contents: string) => {
				fs.writeFileSync(cssPath, contents);
				server.invalidateSource(cssPath);
			};
			return { errors, request, save };
		}

		it('names its classes as the server build does when srcDir reaches it through a symlink', async () => {
			const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-server-linked-css-module')));
			fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
			fileSystem.write(path.join(rootDir, 'shared/card.module.css'), '.card { color: red; }\n');
			const processor = new ScopingProcessor();
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
			processor.setContext(config);
			const link = path.join(config.absolutePaths.srcDir, 'card.module.css');
			fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
			fs.symlinkSync(path.join(rootDir, 'shared/card.module.css'), link);
			const entry = path.join(config.absolutePaths.srcDir, 'card.ts');
			fileSystem.write(entry, "import styles from './card.module.css';\nexport const card = styles.card;\n");

			const built = await new RolldownBuildAdapter().build(
				createServerBuildRequest(config, {
					entrypoints: [entry],
					outdir: path.join(rootDir, 'dist'),
					writeToDisk: false,
					deliveredStylesheets: [link, path.join(rootDir, 'shared/card.module.css')],
				}),
			);
			assertBuildSucceeded(built, 'Build failed');
			const serverClass = /c[0-9a-f]+_card/u.exec(
				built.outputs.map((output) => String(output.content)).join('\n'),
			)?.[0];
			const server = new DevTransformServer({ appConfig: config });
			const response = await server.tryHandleRequest(
				new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/card.module.css`),
			);
			const browserClass = /c[0-9a-f]+_card/u.exec((await response?.text()) ?? '')?.[0];

			expect(serverClass).toBeDefined();
			expect(browserClass).toBe(serverClass);
		});

		it('names its classes by the new target once its link moves to a stylesheet of the same content', async () => {
			const rootDir = path.fromNative(
				fs.realpathSync(createTempRoot('dev-transform-server-retargeted-css-module')),
			);
			fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
			fileSystem.write(path.join(rootDir, 'shared/card.module.css'), '.card { color: red; }\n');
			fileSystem.write(path.join(rootDir, 'shared/other.module.css'), '.card { color: red; }\n');
			const processor = new ScopingProcessor();
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
			processor.setContext(config);
			const link = path.join(config.absolutePaths.srcDir, 'card.module.css');
			fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
			fs.symlinkSync(path.join(rootDir, 'shared/card.module.css'), link);
			const entry = path.join(config.absolutePaths.srcDir, 'card.ts');
			fileSystem.write(entry, "import styles from './card.module.css';\nexport const card = styles.card;\n");
			const serverClass = async () => {
				const built = await new RolldownBuildAdapter().build(
					createServerBuildRequest(config, {
						entrypoints: [entry],
						outdir: path.join(rootDir, 'dist'),
						writeToDisk: false,
						deliveredStylesheets: [link, fs.realpathSync(link)],
					}),
				);
				assertBuildSucceeded(built, 'Build failed');
				return /c[0-9a-f]+_card/u.exec(built.outputs.map((output) => String(output.content)).join('\n'))?.[0];
			};
			const server = new DevTransformServer({ appConfig: config });
			const browserClass = async () => {
				const response = await server.tryHandleRequest(
					new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/card.module.css`),
				);
				return /c[0-9a-f]+_card/u.exec((await response?.text()) ?? '')?.[0];
			};
			const before = await browserClass();

			fs.rmSync(link);
			fs.symlinkSync(path.join(rootDir, 'shared/other.module.css'), link);
			server.invalidateSource(link);
			const after = await browserClass();

			expect(before).toBeDefined();
			expect(after).toBeDefined();
			expect(after).not.toBe(before);
			expect(after).toBe(await serverClass());
		});

		it('answers a failed compile with no last good module of the file its link named before', async () => {
			const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-server-retargeted-failure')));
			fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const srcDir = config.absolutePaths.srcDir;
			fileSystem.write(path.join(srcDir, 'good.ts'), "export const owner = 'good';\n");
			fileSystem.write(path.join(srcDir, 'broken.ts'), 'export const owner = ;\n');
			const link = path.join(srcDir, 'current.ts');
			fs.symlinkSync(path.join(srcDir, 'good.ts'), link);
			const server = new DevTransformServer({ appConfig: config });
			const url = `http://localhost${server.registerModule(link)}`;
			const before = await server.tryHandleRequest(new Request(url));

			fs.rmSync(link);
			fs.symlinkSync(path.join(srcDir, 'broken.ts'), link);
			server.invalidateSource(link);
			const after = await server.tryHandleRequest(new Request(url));

			expect(await before?.text()).toContain('"good"');
			expect(after?.status).toBe(500);
		});

		it('is served as its class map, not as CSS', async () => {
			const { request } = await createModuleServer('.card { color: red; }\n');
			const { status, code } = await request();

			expect(status).toBe(200);
			expect(code).toMatch(
				/^export const card = "c[0-9a-f]+_card";\nexport default \{"card":"c[0-9a-f]+_card"\};\n$/u,
			);
		});

		it('keeps serving the last class map and reports the error until a save compiles again', async () => {
			const { errors, request, save } = await createModuleServer('.card { color: red; }\n');
			const good = await request();

			save('.card { color: red;\n');
			expect(await request()).toEqual(good);
			expect(errors).toHaveLength(1);
			expect(errors[0]).toContain('card.module.css');

			save('.card { color: red; }\n.title { color: blue; }\n');
			const recovered = await request();
			expect(recovered.status).toBe(200);
			expect(recovered.code).toContain('"title":');
			expect(errors).toHaveLength(1);
		});
	});

	describe('a script module that fails to compile', () => {
		async function createScriptServer(source: string) {
			const rootDir = createTempRoot('dev-transform-server-script-recovery');
			const scriptPath = path.join(rootDir, 'src', 'components', 'counter.ts');
			fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
			fs.writeFileSync(scriptPath, source);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const errors: string[] = [];
			const server = new DevTransformServer({
				appConfig: config,
				onTransformError: (message) => errors.push(message),
			});
			const url = server.registerModule(scriptPath);
			const request = async () => {
				const response = await server.tryHandleRequest(new Request(`http://localhost${url}`));
				return { status: response?.status, code: await response?.text() };
			};
			const save = (contents: string) => {
				fs.writeFileSync(scriptPath, contents);
				server.invalidateSource(scriptPath);
			};
			return { server, errors, request, save, scriptPath };
		}

		it('keeps serving the last compiled module and reports the error until a save compiles again', async () => {
			const { server, errors, request, save } = await createScriptServer('export const value = "good";');
			const good = await request();
			expect(good.status).toBe(200);

			save('export const value = ;');
			expect(await request()).toEqual(good);
			expect(errors).toHaveLength(1);
			expect(errors[0]).toContain('counter.ts');
			expect(server.getFailureMessages()).toEqual(errors);

			save('export const value = "fixed";');
			const fixed = await request();
			expect(fixed.status).toBe(200);
			expect(fixed.code).toContain('"fixed"');
			expect(server.getFailureMessages()).toEqual([]);
		});

		it('answers 500 with the error when the script never compiled', async () => {
			const { errors, request } = await createScriptServer('export const value = ;');

			const response = await request();

			expect(response.status).toBe(500);
			expect(response.code).toContain('counter.ts');
			expect(errors).toHaveLength(1);
		});

		it('answers 404 once a script that compiled before is deleted', async () => {
			const { server, request, scriptPath } = await createScriptServer('export const value = "good";');
			expect((await request()).status).toBe(200);

			fs.rmSync(scriptPath);
			server.invalidateSource(scriptPath);

			expect((await request()).status).toBe(404);
		});
	});

	describe('a stylesheet whose Processor throws', () => {
		class StrictProcessor extends Processor {
			async setup(): Promise<void> {}

			override async transformStylesheet(css: string): Promise<{ css: string }> {
				if (css.includes('{{')) throw new Error('Unclosed block');
				return { css: css.replace('@apply text-red;', 'color: red;') };
			}
		}

		async function createStylesheetServer(css: string) {
			const rootDir = createTempRoot('dev-transform-server-css-recovery');
			const cssPath = path.join(rootDir, 'src', 'components', 'card.css');
			fs.mkdirSync(path.dirname(cssPath), { recursive: true });
			fs.writeFileSync(cssPath, css);
			const config = await finalizeEcoPagesConfig({
				rootDir,
				integrations: [],
				processors: [
					new StrictProcessor({
						name: 'strict',
						capabilities: [{ kind: 'stylesheet', extensions: ['*.css'] }],
					}),
				],
			});
			const errors: string[] = [];
			const server = new DevTransformServer({
				appConfig: config,
				onTransformError: (message) => errors.push(message),
			});
			const url = server.registerModule(cssPath);
			const request = async () => {
				const response = await server.tryHandleRequest(new Request(`http://localhost${url}`));
				return { status: response?.status, code: await response?.text() };
			};
			const save = (contents: string) => {
				fs.writeFileSync(cssPath, contents);
				server.invalidateSource(cssPath);
			};
			return { server, errors, request, save, cssPath };
		}

		const GOOD = '.card { @apply text-red; }';
		const COMPILED = { status: 200, code: 'export default ".card { color: red; }";\n' };

		it('keeps serving the last compiled module and reports the error until a save compiles again', async () => {
			const { server, errors, request, save } = await createStylesheetServer(GOOD);
			expect(await request()).toEqual(COMPILED);

			save('.card {{');
			expect(await request()).toEqual(COMPILED);
			expect(errors).toHaveLength(1);
			expect(errors[0]).toContain('card.css');
			expect(errors[0]).toContain('Unclosed block');
			expect(server.getFailureMessages()).toEqual(errors);

			save('.card { @apply text-red; margin: 0; }');
			expect(await request()).toEqual({
				status: 200,
				code: 'export default ".card { color: red; margin: 0; }";\n',
			});
			expect(errors).toHaveLength(1);
			expect(server.getFailureMessages()).toEqual([]);
		});

		it('answers 404 once a stylesheet that compiled before is deleted', async () => {
			const { server, request, cssPath } = await createStylesheetServer(GOOD);
			expect(await request()).toEqual(COMPILED);

			fs.rmSync(cssPath);
			server.invalidateSource(cssPath);

			expect((await request()).status).toBe(404);
		});

		it('answers 500 when the stylesheet never compiled', async () => {
			const { errors, request } = await createStylesheetServer('.card {{');

			const response = await request();

			expect(response.status).toBe(500);
			expect(response.code).toContain('Unclosed block');
			expect(errors).toHaveLength(1);
		});
	});

	function writeFixturePackage(rootDir: string, name: string, source: string): void {
		const packageDir = path.join(rootDir, 'node_modules', name);
		fs.mkdirSync(packageDir, { recursive: true });
		fs.writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name, version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		fs.writeFileSync(path.join(packageDir, 'index.js'), source);
	}

	async function requestConsumer(server: DevTransformServer, sourcePath: string, code: string): Promise<string> {
		fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
		fs.writeFileSync(sourcePath, code);
		const response = await server.tryHandleRequest(
			new Request(`http://localhost${server.registerModule(sourcePath)}`),
		);
		expect(response?.status).toBe(200);
		return (await response?.text()) ?? '';
	}

	function vendorBuildsUnder(bundle: { mock: { calls: unknown[][] } }, rootDir: string): number {
		const modules = path.join(path.fromNative(fs.realpathSync(rootDir)), 'node_modules');
		return bundle.mock.calls.filter(([options]) =>
			Object.values((options as { entrypoints: Record<string, string> }).entrypoints).some((entry) =>
				entry.startsWith(modules),
			),
		).length;
	}

	it('builds the vendor graph once for a module that imports five new packages', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-batch');
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ name: 'vendor-batch-app', type: 'module' }),
		);
		const names = ['lib-a', 'lib-b', 'lib-c', 'lib-d', 'lib-e'];
		for (const name of names) writeFixturePackage(rootDir, name, `export const marker = '${name}';\n`);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

		const code = await requestConsumer(
			server,
			path.join(config.absolutePaths.srcDir, 'many-vendors.ts'),
			`${names.map((name, index) => `import { marker as m${index} } from '${name}';`).join('\n')}\nexport const markers = [m0, m1, m2, m3, m4];\n`,
		);

		expect(code.match(/\/assets\/vendors\//gu)).toHaveLength(5);
		expect(vendorBuildsUnder(bundle, rootDir)).toBe(1);
	});

	it.each(['constructor', 'addContributor'] as const)(
		'builds the vendor entries a contributor declares through %s in the first vendor build',
		async (registration) => {
			const rootDir = createTempRoot('dev-transform-known-vendors');
			fs.writeFileSync(
				path.join(rootDir, 'package.json'),
				JSON.stringify({ name: 'known-vendors', type: 'module' }),
			);
			for (const name of ['lib-a', 'lib-b'])
				writeFixturePackage(rootDir, name, `export const marker = '${name}';\n`);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const contributor = {
				getVendorEntries: () => ({ resolveFrom: rootDir, specifiers: ['lib-a', 'lib-b'] }),
			};
			const server = new DevTransformServer({
				appConfig: config,
				contributors: registration === 'constructor' ? [contributor] : [],
			});
			if (registration === 'addContributor') server.addContributor(contributor);
			const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

			await requestConsumer(
				server,
				path.join(config.absolutePaths.srcDir, 'a.ts'),
				"export { marker } from 'lib-a';\n",
			);
			await requestConsumer(
				server,
				path.join(config.absolutePaths.srcDir, 'b.ts'),
				"export { marker } from 'lib-b';\n",
			);

			expect(vendorBuildsUnder(bundle, rootDir)).toBe(1);
		},
	);

	describe('a bare import resolves from the module that imports it', () => {
		/** Writes an ES module package at `packageDir` whose `index.js` exports `marker`. */
		function writePackageAt(packageDir: string, name: string, version: string, marker: string): void {
			fs.mkdirSync(packageDir, { recursive: true });
			fs.writeFileSync(
				path.join(packageDir, 'package.json'),
				JSON.stringify({ name, version, type: 'module', module: 'index.js' }),
			);
			fs.writeFileSync(path.join(packageDir, 'index.js'), `export const marker = '${marker}';\n`);
		}

		/** An app with a workspace package `host` at `packages/host`, laid out as pnpm links it. */
		async function createWorkspaceApp(prefix: string) {
			const rootDir = path.fromNative(fs.realpathSync(createTempRoot(prefix)));
			fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
			const hostDir = path.join(rootDir, 'packages', 'host');
			fs.mkdirSync(path.join(hostDir, 'src'), { recursive: true });
			fs.writeFileSync(path.join(hostDir, 'package.json'), JSON.stringify({ name: 'host', type: 'module' }));
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			return { rootDir, hostDir, config, server: new DevTransformServer({ appConfig: config }) };
		}

		async function vendorUrlOf(server: DevTransformServer, importerPath: string, specifier: string) {
			const code = await server.rewriteImports(`export { marker } from '${specifier}';\n`, importerPath);
			const url = code.match(/['"](\/assets\/vendors\/[^'"]+)['"]/u)?.[1];
			if (!url) throw new Error(`no vendor URL in ${code}`);
			return url;
		}

		async function readVendor(server: DevTransformServer, url: string) {
			const response = await server.tryHandleRequest(new Request(`http://localhost${url}`));
			expect(response?.status).toBe(200);
			return (await response?.text()) ?? '';
		}

		it('serves a dependency that only the importing workspace package declares', async () => {
			const { rootDir, hostDir, server } = await createWorkspaceApp('dev-transform-vendor-transitive');
			writePackageAt(path.join(hostDir, 'node_modules', 'host-only-lib'), 'host-only-lib', '1.0.0', 'host-only');
			expect(fs.existsSync(path.join(rootDir, 'node_modules', 'host-only-lib'))).toBe(false);

			const url = await vendorUrlOf(server, path.join(hostDir, 'src', 'hydrate.js'), 'host-only-lib');

			expect(await readVendor(server, url)).toContain('"host-only"');
		});

		it("serves a linked package's dependency from beside it in the pnpm store", async () => {
			const { rootDir, server } = await createWorkspaceApp('dev-transform-vendor-linked-importer');
			const store = path.join(rootDir, 'node_modules', '.pnpm', 'linked-host@1.0.0', 'node_modules');
			writePackageAt(path.join(store, 'linked-host'), 'linked-host', '1.0.0', 'linked-host');
			writePackageAt(path.join(store, 'store-only-lib'), 'store-only-lib', '1.0.0', 'store-only');
			fs.symlinkSync(path.join(store, 'linked-host'), path.join(rootDir, 'node_modules', 'linked-host'), 'dir');

			const url = await vendorUrlOf(
				server,
				path.join(rootDir, 'node_modules', 'linked-host', 'hydrate.js'),
				'store-only-lib',
			);

			expect(await readVendor(server, url)).toContain('"store-only"');
		});

		it('gives a script that links a package the URL an import of it gets', async () => {
			const { rootDir, hostDir, server } = await createWorkspaceApp('dev-transform-vendor-script-url');
			writePackageAt(path.join(hostDir, 'node_modules', 'bootstrap-lib'), 'bootstrap-lib', '1.0.0', 'boot');
			const importer = path.join(hostDir, 'src', 'hydrate.js');

			const url = await server.resolveImportUrl('bootstrap-lib', importer);

			expect(url).toBe(await vendorUrlOf(server, importer, 'bootstrap-lib'));
			expect(await readVendor(server, url)).toContain('"boot"');
			expect(fs.existsSync(path.join(rootDir, 'node_modules', 'bootstrap-lib'))).toBe(false);
		});

		it('gives two installed versions of one package two vendor URLs', async () => {
			const { rootDir, hostDir, config, server } = await createWorkspaceApp('dev-transform-vendor-versions');
			writePackageAt(path.join(rootDir, 'node_modules', 'dup-lib'), 'dup-lib', '1.0.0', 'dup-one');
			writePackageAt(path.join(hostDir, 'node_modules', 'dup-lib'), 'dup-lib', '2.0.0', 'dup-two');

			const appUrl = await vendorUrlOf(server, path.join(config.absolutePaths.srcDir, 'page.js'), 'dup-lib');
			const hostUrl = await vendorUrlOf(server, path.join(hostDir, 'src', 'hydrate.js'), 'dup-lib');

			expect(appUrl).not.toBe(hostUrl);
			expect(await readVendor(server, appUrl)).toContain('"dup-one"');
			expect(await readVendor(server, hostUrl)).toContain('"dup-two"');
		});

		it('gives a package that two importers resolve to the same file one vendor URL', async () => {
			const { rootDir, hostDir, config, server } = await createWorkspaceApp('dev-transform-vendor-linked');
			const storeDir = path.join(
				rootDir,
				'node_modules',
				'.pnpm',
				'shared-lib@1.0.0',
				'node_modules',
				'shared-lib',
			);
			writePackageAt(storeDir, 'shared-lib', '1.0.0', 'shared');
			for (const modules of [path.join(rootDir, 'node_modules'), path.join(hostDir, 'node_modules')]) {
				fs.mkdirSync(modules, { recursive: true });
				fs.symlinkSync(storeDir, path.join(modules, 'shared-lib'), 'dir');
			}

			const appUrl = await vendorUrlOf(server, path.join(config.absolutePaths.srcDir, 'page.js'), 'shared-lib');
			const hostUrl = await vendorUrlOf(server, path.join(hostDir, 'src', 'hydrate.js'), 'shared-lib');

			expect(hostUrl).toBe(appUrl);
		});
	});

	it('rebuilds the vendor graph when the lockfile changes', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-lockfile');
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ name: 'vendor-lockfile-app', type: 'module' }),
		);
		const lockfile = path.join(rootDir, 'pnpm-lock.yaml');
		fs.writeFileSync(lockfile, 'lockfileVersion: one\n');
		writeFixturePackage(rootDir, 'fixture-lib', "export const release = 'release-one';\n");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const consumer = await requestConsumer(
			server,
			path.join(config.absolutePaths.srcDir, 'vendor-consumer.ts'),
			"import { release } from 'fixture-lib';\nexport { release };\n",
		);
		const vendorUrl = consumer.match(/['"](\/assets\/vendors\/[^'"]+)['"]/u)?.[1];
		const readVendor = async () =>
			(await server.tryHandleRequest(new Request(`http://localhost${vendorUrl}`)))?.text();
		expect(await readVendor()).toContain('release-one');

		writeFixturePackage(rootDir, 'fixture-lib', "export const release = 'release-two';\n");
		expect(await readVendor()).toContain('release-one');

		fs.writeFileSync(lockfile, 'lockfileVersion: two, reinstalled\n');
		const later = new Date(Date.now() + 60_000);
		fs.utimesSync(lockfile, later, later);
		vi.spyOn(Date, 'now').mockReturnValue(later.getTime());
		expect(await readVendor()).toContain('release-two');
	});

	describe('warmupBrowserGraph', () => {
		it('builds the scanned browser graph before the first module request', async () => {
			const rootDir = createTempRoot('dev-transform-warmup');
			fs.writeFileSync(
				path.join(rootDir, 'package.json'),
				JSON.stringify({ name: 'warmup-app', type: 'module' }),
			);
			writeFixturePackage(rootDir, 'fixture-lib', "export const marker = 'fixture-lib';\n");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const script = path.join(config.absolutePaths.srcDir, 'counter.script.ts');
			fs.mkdirSync(path.dirname(script), { recursive: true });
			fs.writeFileSync(script, "import { marker } from 'fixture-lib';\nexport const count = marker;\n");
			const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

			await server.warmupBrowserGraph({ entryFiles: [script] });

			const persisted = fs.readFileSync(
				path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'),
				'utf8',
			);
			expect(persisted).toContain('fixture-lib');
			const buildsDuringWarmup = vendorBuildsUnder(bundle, rootDir);
			expect(buildsDuringWarmup).toBeGreaterThan(0);

			const consumer = await requestConsumer(server, script, fs.readFileSync(script, 'utf8'));
			const vendorUrl = consumer.match(/['"](\/assets\/vendors\/[^'"]+)['"]/u)?.[1];
			assert.ok(vendorUrl);
			expect(
				await (await server.tryHandleRequest(new Request(`http://localhost${vendorUrl}`)))?.text(),
			).toContain('fixture-lib');
			expect(vendorBuildsUnder(bundle, rootDir)).toBe(buildsDuringWarmup);
		});

		it('rescans a file changed between processes and leaves unchanged files to the persisted seed', async () => {
			const rootDir = createTempRoot('dev-transform-warmup-restart');
			fs.writeFileSync(
				path.join(rootDir, 'package.json'),
				JSON.stringify({ name: 'warmup-restart', type: 'module' }),
			);
			writeFixturePackage(rootDir, 'kept-lib', "export const marker = 'kept-lib';\n");
			writeFixturePackage(rootDir, 'added-lib', "export const marker = 'added-lib';\n");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const script = path.join(config.absolutePaths.srcDir, 'counter.script.ts');
			fs.mkdirSync(path.dirname(script), { recursive: true });
			const first = new DevTransformServer({ appConfig: config });
			fs.writeFileSync(script, "import { marker } from 'kept-lib';\nexport const count = marker;\n");
			await first.warmupBrowserGraph({ entryFiles: [script] });

			fs.writeFileSync(script, "import { marker } from 'added-lib';\nexport const count = marker;\n");
			const restarted = new DevTransformServer({ appConfig: config });
			await restarted.warmupBrowserGraph({ entryFiles: [script] });

			const persisted = fs.readFileSync(
				path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'),
				'utf8',
			);
			expect(persisted).toContain('added-lib');
			expect(persisted).toContain('kept-lib');
		});

		it.each([
			['the tsconfig', '{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"fixture-jsx"}}', ''],
			['a pragma', '{"compilerOptions":{"jsx":"react-jsx"}}', '/** @jsxImportSource fixture-jsx */\n'],
		])(
			'serves an unchanged scanned module whose JSX compile imports the runtime %s names, from the warmup build',
			async (_source, tsconfig, pragma) => {
				const rootDir = createTempRoot('dev-transform-warmup-jsx-runtime');
				fs.writeFileSync(
					path.join(rootDir, 'package.json'),
					JSON.stringify({ name: 'warmup-jsx-runtime', type: 'module' }),
				);
				fs.writeFileSync(path.join(rootDir, 'tsconfig.json'), tsconfig);
				writeFixturePackage(rootDir, 'fixture-jsx', "export const marker = 'fixture-jsx';\n");
				fs.writeFileSync(
					path.join(rootDir, 'node_modules', 'fixture-jsx', 'jsx-runtime.js'),
					"export const jsx = (type, props) => ({ type, props, runtime: 'fixture-jsx' });\n",
				);
				const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
				const server = new DevTransformServer({ appConfig: config });
				const script = path.join(config.absolutePaths.srcDir, 'widget.script.tsx');
				fs.mkdirSync(path.dirname(script), { recursive: true });
				fs.writeFileSync(script, `${pragma}export const widget = <span>widget</span>;\n`);
				const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

				await server.warmupBrowserGraph({ entryFiles: [script] });
				const buildsDuringWarmup = vendorBuildsUnder(bundle, rootDir);

				const response = await server.tryHandleRequest(
					new Request(`http://localhost${server.registerModule(script)}`),
				);
				expect(response?.status).toBe(200);
				expect(await response?.text()).toMatch(/\/assets\/vendors\/fixture-jsx[^'"]*jsx-runtime[^'"]*\.js/u);
				expect(vendorBuildsUnder(bundle, rootDir)).toBe(buildsDuringWarmup);
			},
		);

		/** Warms up a fresh server on `entryFiles`, requests `requested`, and reports its status and the vendor builds it caused. */
		async function serveAfterWarmup(
			rootDir: string,
			entryFiles: string[],
			requested: string,
			options: { integrations?: IntegrationPlugin[]; contributors?: DevTransformBundleContributor[] } = {},
		): Promise<{ status: number | undefined; code: string; buildsAfterWarmup: number }> {
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: options.integrations ?? [] });
			const server = new DevTransformServer({ appConfig: config, contributors: options.contributors });
			const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
			await server.warmupBrowserGraph({ entryFiles });
			const buildsDuringWarmup = vendorBuildsUnder(bundle, rootDir);
			for (const entry of entryFiles) {
				await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(entry)}`));
			}
			const response = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(requested)}`),
			);
			return {
				status: response?.status,
				code: (await response?.text()) ?? '',
				buildsAfterWarmup: vendorBuildsUnder(bundle, rootDir) - buildsDuringWarmup,
			};
		}

		function createWarmupApp(prefix: string, packages: string[]): string {
			const rootDir = createTempRoot(prefix);
			fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: prefix, type: 'module' }));
			for (const name of packages) writeFixturePackage(rootDir, name, `export const marker = '${name}';\n`);
			return rootDir;
		}

		function writeSource(rootDir: string, file: string, source: string): string {
			const filePath = path.join(rootDir, file);
			fs.mkdirSync(path.dirname(filePath), { recursive: true });
			fs.writeFileSync(filePath, source);
			return filePath;
		}

		it("serves a module whose JSX an Integration's extension owns, from the warmup build", async () => {
			const rootDir = createWarmupApp('dev-transform-warmup-jsx-ownership', ['react-lib', 'kita-lib']);
			fs.writeFileSync(
				path.join(rootDir, 'node_modules', 'react-lib', 'jsx-runtime.js'),
				'export const jsx = () => null;\n',
			);
			fs.writeFileSync(
				path.join(rootDir, 'node_modules', 'kita-lib', 'jsx-runtime.js'),
				'export const jsx = () => null;\n',
			);
			fs.writeFileSync(
				path.join(rootDir, 'tsconfig.json'),
				'{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"react-lib"}}',
			);
			const script = writeSource(
				rootDir,
				'src/widget.script.ts',
				"import { badge } from './badge.kita.tsx';\nexport const widget = () => badge;\n",
			);
			const badge = writeSource(rootDir, 'src/badge.kita.tsx', 'export const badge = <span />;\n');
			const kitaLike = defineIntegration({
				name: 'kita-like',
				extensions: ['.kita.tsx'],
				jsxImportSource: 'kita-lib',
				renderer: KitaLikeRenderer,
			});

			const served = await serveAfterWarmup(rootDir, [script], badge, { integrations: [kitaLike()] });

			expect(served.status).toBe(200);
			expect(served.code).toMatch(/\/assets\/vendors\/kita-lib[^'"]*jsx-runtime/u);
			expect(served.buildsAfterWarmup).toBe(0);
		});

		it('serves a module whose Integration plugin adds a dynamic import, from the warmup build', async () => {
			const rootDir = createWarmupApp('dev-transform-warmup-plugin-import', ['lazy-lib']);
			const page = writeSource(rootDir, 'src/pages/index.mdx', '# Title\n');
			const contributor: DevTransformBundleContributor = {
				ownsModule: (sourcePath) => sourcePath === page,
				getModulePlugins: async () => [
					{
						name: 'compiles-mdx-like',
						setup(build) {
							build.onLoad({ filter: /index\.mdx$/u }, () => ({
								contents:
									"export const load = () => import('lazy-lib');\nexport default () => 'Title';\n",
								loader: 'js',
							}));
						},
					},
				],
			};

			const served = await serveAfterWarmup(rootDir, [page], page, { contributors: [contributor] });

			expect(served.status).toBe(200);
			expect(served.code).toMatch(/\/assets\/vendors\/lazy-lib/u);
			expect(served.buildsAfterWarmup).toBe(0);
		});

		it('serves the module Worker a script starts, from the warmup build', async () => {
			const rootDir = createWarmupApp('dev-transform-warmup-worker', ['worker-lib']);
			const script = writeSource(
				rootDir,
				'src/resize.script.ts',
				"export const worker = new Worker(new URL('./resize.worker.ts', import.meta.url), { type: 'module' });\n",
			);
			const worker = writeSource(
				rootDir,
				'src/resize.worker.ts',
				"import { marker } from 'worker-lib';\npostMessage(marker);\n",
			);

			const served = await serveAfterWarmup(rootDir, [script], worker);

			expect(served.status).toBe(200);
			expect(served.code).toMatch(/\/assets\/vendors\/worker-lib/u);
			expect(served.buildsAfterWarmup).toBe(0);
		});

		it('remembers a package first found when a module the scan did not reach is served, and builds it before the next start answers', async () => {
			const rootDir = createWarmupApp('dev-transform-warmup-late-entry', ['scanned-lib', 'late-lib']);
			const script = writeSource(
				rootDir,
				'src/app.script.ts',
				"import { marker } from 'scanned-lib';\nexport const app = marker;\n",
			);
			const lateModule = writeSource(
				rootDir,
				'src/components/post-body.tsx',
				"import { marker } from 'late-lib';\nexport const body = marker;\n",
			);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const first = new DevTransformServer({ appConfig: config });
			await first.warmupBrowserGraph({ entryFiles: [script] });
			const discovered = await first.tryHandleRequest(
				new Request(`http://localhost${first.registerModule(lateModule)}`),
			);
			expect(discovered?.status).toBe(200);
			expect(await discovered?.text()).toMatch(/\/assets\/vendors\/late-lib/u);

			const restarted = new DevTransformServer({ appConfig: config });
			const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
			await restarted.warmupBrowserGraph({ entryFiles: [script] });
			const buildsDuringWarmup = vendorBuildsUnder(bundle, rootDir);
			const builtDuringWarmup = bundle.mock.calls.some(([options]) =>
				Object.values((options as { entrypoints: Record<string, string> }).entrypoints).some((entry) =>
					entry.includes(`${path.sep}late-lib${path.sep}`),
				),
			);
			const served = await restarted.tryHandleRequest(
				new Request(`http://localhost${restarted.registerModule(lateModule)}`),
			);

			expect(builtDuringWarmup).toBe(true);
			expect(served?.status).toBe(200);
			expect(vendorBuildsUnder(bundle, rootDir)).toBe(buildsDuringWarmup);
		});

		it('compiles an invalidated module again, even when the startup crawl compiled it', async () => {
			const rootDir = createWarmupApp('dev-transform-warmup-invalidate', []);
			const data = writeSource(rootDir, 'data.txt', 'before');
			const script = writeSource(
				rootDir,
				'src/x.script.ts',
				"import value from 'virtual:data';\nexport const v = value;\n",
			);
			const contributor: DevTransformBundleContributor = {
				ownsModule: () => true,
				getModulePlugins: async () => [
					{
						name: 'virtual-data',
						setup(build) {
							build.onResolve({ filter: /^virtual:data$/u }, () => ({ path: '\0virtual:data' }));
							build.onLoad({ filter: /^\0virtual:data$/u }, () => ({
								contents: `export default ${JSON.stringify(fs.readFileSync(data, 'utf8'))};`,
								loader: 'js',
							}));
						},
					},
				],
			};
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config, contributors: [contributor] });
			await server.warmupBrowserGraph({ entryFiles: [script] });
			const get = async () =>
				(await server.tryHandleRequest(
					new Request(`http://localhost${server.registerModule(script)}`),
				))!.text();

			expect(await get()).toContain('"before"');
			fs.writeFileSync(data, 'after');
			server.invalidateSource(script);

			expect(await get()).toContain('"after"');
		});

		it("builds the packages of a module's closure before serving a module no crawl reached", async () => {
			const rootDir = createWarmupApp('dev-transform-crawl-on-serve', ['page-lib', 'island-lib']);
			const page = writeSource(
				rootDir,
				'src/pages/index.tsx',
				"import { marker } from 'page-lib';\nexport const load = () => import('../components/island.ts');\nexport default marker;\n",
			);
			const island = writeSource(
				rootDir,
				'src/components/island.ts',
				"import { marker } from 'island-lib';\nexport default marker;\n",
			);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			await server.warmupBrowserGraph({ entryFiles: [] });
			const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

			const pageResponse = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(page)}`),
			);
			const buildsForPage = vendorBuildsUnder(bundle, rootDir);
			const islandResponse = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(island)}`),
			);

			expect(pageResponse?.status).toBe(200);
			expect(islandResponse?.status).toBe(200);
			expect(buildsForPage).toBe(1);
			expect(vendorBuildsUnder(bundle, rootDir)).toBe(buildsForPage);
		});

		it('serves a module whose closure a running crawl is still reading only once that crawl has built its packages', async () => {
			const rootDir = createWarmupApp('dev-transform-crawl-pending', ['child-lib']);
			const entry = writeSource(rootDir, 'src/pages/entry.ts', "export { child } from './child.ts';\n");
			const child = writeSource(rootDir, 'src/pages/child.ts', "export { marker as child } from 'child-lib';\n");
			let release: () => void = () => {};
			const gate = new Promise<void>((resolve) => {
				release = resolve;
			});
			let childCompileStarted: () => void = () => {};
			const started = new Promise<void>((resolve) => {
				childCompileStarted = resolve;
			});
			let gated = false;
			const contributor: DevTransformBundleContributor = {
				ownsModule: (sourcePath) => sourcePath === child,
				getModulePlugins: async () => [
					{
						name: 'pauses-first-child-compile',
						setup(build) {
							build.onLoad({ filter: /child\.ts$/u }, async (args) => {
								if (!gated) {
									gated = true;
									childCompileStarted();
									await gate;
								}
								return { contents: fs.readFileSync(args.path, 'utf8'), loader: 'ts' };
							});
						},
					},
				],
			};
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config, contributors: [contributor] });
			await server.warmupBrowserGraph({ entryFiles: [] });

			const crawl = server.ensureBrowserGraph([{ path: entry }]);
			await started;
			let childSettled = false;
			const childServed = server
				.tryHandleRequest(new Request(`http://localhost${server.registerModule(entry)}`))
				.finally(() => {
					childSettled = true;
				});
			await new Promise((resolve) => setTimeout(resolve, 300));
			const settledBeforeRelease = childSettled;
			release();
			await crawl;
			const response = await childServed;

			expect(settledBeforeRelease).toBe(false);
			expect(response?.status).toBe(200);
		});

		it('never serves or keeps a compile that read the source before a save it was invalidated by', async () => {
			const rootDir = createWarmupApp('dev-transform-stale-compile', []);
			const counter = writeSource(rootDir, 'src/counter.ts', 'export const value = "before";\n');
			let release: () => void = () => {};
			const gate = new Promise<void>((resolve) => {
				release = resolve;
			});
			let firstReadDone: () => void = () => {};
			const firstRead = new Promise<void>((resolve) => {
				firstReadDone = resolve;
			});
			let paused = false;
			const contributor: DevTransformBundleContributor = {
				ownsModule: (sourcePath) => sourcePath === counter,
				getModulePlugins: async () => [
					{
						name: 'pauses-after-reading',
						setup(build) {
							build.onLoad({ filter: /counter\.ts$/u }, async (args) => {
								const contents = fs.readFileSync(args.path, 'utf8');
								if (!paused) {
									paused = true;
									firstReadDone();
									await gate;
								}
								return { contents, loader: 'ts' };
							});
						},
					},
				],
			};
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config, contributors: [contributor] });
			await server.warmupBrowserGraph({ entryFiles: [] });
			const url = server.registerModule(counter);

			const first = requireBuildQueue(config).withRequestScope(() =>
				server.tryHandleRequest(new Request(`http://localhost${url}`)),
			);
			await firstRead;
			fs.writeFileSync(counter, 'export const value = "after";\n');
			server.invalidateSource(counter);
			release();

			expect(await (await first)?.text()).toContain('"after"');
			expect(await (await server.tryHandleRequest(new Request(`http://localhost${url}`)))?.text()).toContain(
				'"after"',
			);
		});

		it('reports the inputs a crawl compile watched, so editing one makes the next crawl read the module again', async () => {
			const rootDir = createWarmupApp('dev-transform-crawl-watched', ['lib-a', 'lib-b']);
			const choice = writeSource(rootDir, 'src/choice.txt', 'lib-a');
			const script = writeSource(rootDir, 'src/app.script.ts', 'export const app = 1;\n');
			const index = new BuildInputDependencyIndex();
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({
				appConfig: config,
				contributors: [
					{
						ownsModule: (sourcePath) => sourcePath === script,
						getModulePlugins: async () => [
							{
								name: 'imports-the-chosen-package',
								setup(build) {
									build.transform({ filter: /app\.script\.ts$/u }, () => {
										build.addWatchFile(choice);
										return `export { marker } from '${fs.readFileSync(choice, 'utf8')}';\n`;
									});
								},
							},
						],
					},
				],
				onModuleDependencies: (modulePath, dependencies) =>
					index.register({ consumer: 'entrypoint', key: modulePath }, [modulePath, ...dependencies]),
			});
			await server.warmupBrowserGraph({ entryFiles: [script] });

			fs.writeFileSync(choice, 'lib-b');
			for (const modulePath of index.resolveKeys('entrypoint', choice)) server.invalidateSource(modulePath);
			server.invalidateSource(choice);
			const crawl = await server.ensureBrowserGraph([{ path: script }]);
			const served = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(script)}`),
			);

			expect(crawl.entrySources.map((source) => source.specifier)).toEqual(['lib-b']);
			expect(await served?.text()).toMatch(/\/assets\/vendors\/lib-b/u);
		});

		it('serves a first-visit module from the compile its crawl made, compiling it once', async () => {
			const rootDir = createWarmupApp('dev-transform-crawl-handoff', ['page-lib']);
			const page = writeSource(rootDir, 'src/pages/index.ts', "export { marker } from 'page-lib';\n");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			await server.warmupBrowserGraph({ entryFiles: [] });
			const compile = vi.spyOn(DevTransformBundler.prototype, 'compileModule');

			await server.ensureBrowserGraph([{ path: page }]);
			const served = await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(page)}`));

			expect(served?.status).toBe(200);
			expect(compile).toHaveBeenCalledOnce();
		});

		it('compiles and crawls again with the plugins an Integration provides once its setup completes', async () => {
			const rootDir = createWarmupApp('dev-transform-setup-change', ['added-lib']);
			const script = writeSource(rootDir, 'src/app.script.ts', 'export const app = 1;\n');
			let ready = false;
			const contributor: DevTransformBundleContributor = {
				ownsModule: (sourcePath) => sourcePath === script,
				getModulePlugins: async () =>
					ready
						? [
								{
									name: 'adds-an-import-after-setup',
									setup(build) {
										build.onLoad({ filter: /app\.script\.ts$/u }, () => ({
											contents: "export { marker } from 'added-lib';\n",
											loader: 'ts',
										}));
									},
								},
							]
						: [],
			};
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config, contributors: [contributor] });
			await server.warmupBrowserGraph({ entryFiles: [script] });

			ready = true;
			server.invalidateAll();
			const crawl = await server.ensureBrowserGraph([{ path: script }]);
			const served = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(script)}`),
			);

			expect(crawl.entrySources.map((source) => source.specifier)).toEqual(['added-lib']);
			expect(await served?.text()).toMatch(/\/assets\/vendors\/added-lib/u);
		});

		it('builds the vendors again with the vendor plugins an Integration provides once its setup completes', async () => {
			const rootDir = createWarmupApp('dev-transform-setup-vendor-plugins', ['fixture-lib']);
			let ready = false;
			const contributor: DevTransformBundleContributor = {
				getVendorEntries: () => ({ resolveFrom: rootDir, specifiers: ['fixture-lib'] }),
				getVendorBundlePlugins: async () =>
					ready
						? [
								{
									name: 'transforms-fixture-lib-after-setup',
									setup(build) {
										build.onLoad({ filter: /fixture-lib[\\/]index\.js$/u }, () => ({
											contents: "export const marker = 'transformed-after-setup';\n",
											loader: 'js',
										}));
									},
								},
							]
						: [],
			};
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config, contributors: [contributor] });
			await server.warmupBrowserGraph({ entryFiles: [] });
			const url = await server.resolveImportUrl('fixture-lib', path.join(rootDir, 'package.json'));
			expect(await (await server.tryHandleRequest(new Request(`http://localhost${url}`)))?.text()).not.toContain(
				'transformed-after-setup',
			);

			ready = true;
			server.invalidateAll();

			const served = await server.tryHandleRequest(new Request(`http://localhost${url}`));
			expect(await served?.text()).toContain('transformed-after-setup');
		});

		it('shares one vendor build between concurrent crawls of different pages', async () => {
			const rootDir = createWarmupApp('dev-transform-crawl-concurrent', ['first-lib', 'second-lib']);
			const first = writeSource(rootDir, 'src/pages/first.ts', "export { marker } from 'first-lib';\n");
			const second = writeSource(rootDir, 'src/pages/second.ts', "export { marker } from 'second-lib';\n");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			await server.warmupBrowserGraph({ entryFiles: [] });
			const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

			await Promise.all([
				server.ensureBrowserGraph([{ path: first }]),
				server.ensureBrowserGraph([{ path: second }]),
			]);

			expect(vendorBuildsUnder(bundle, rootDir)).toBe(1);
		});

		it('adds and serves a package whose resolution changed after a crawl', async () => {
			const rootDir = createWarmupApp('dev-transform-crawl-resolution', ['moved-lib']);
			const source = "export { marker } from 'moved-lib';\n";
			const script = writeSource(rootDir, 'src/widgets/app.script.ts', source);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			await server.warmupBrowserGraph({ entryFiles: [script] });
			const otherDir = path.join(rootDir, 'src', 'other');
			writeSource(rootDir, 'src/other/app.script.ts', source);
			writeSource(
				rootDir,
				'src/other/node_modules/moved-lib/package.json',
				JSON.stringify({ name: 'moved-lib', version: '2.0.0', type: 'module', module: 'index.js' }),
			);
			writeSource(
				rootDir,
				'src/other/node_modules/moved-lib/index.js',
				"export const marker = 'moved-lib-two';\n",
			);
			fs.rmSync(path.join(rootDir, 'src', 'widgets'), { recursive: true });
			fs.symlinkSync(otherDir, path.join(rootDir, 'src', 'widgets'), 'dir');

			const response = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(script)}`),
			);
			const vendorUrl = (await response?.text())?.match(/['"](\/assets\/vendors\/[^'"]+)['"]/u)?.[1];

			expect(response?.status).toBe(200);
			assert.ok(vendorUrl);
			expect(
				await (await server.tryHandleRequest(new Request(`http://localhost${vendorUrl}`)))?.text(),
			).toContain('moved-lib-two');
		});
	});
	describe('under edits made while a compile or build runs', () => {
		function writePackage(rootDir: string, name: string): void {
			const packageDir = path.join(rootDir, 'node_modules', name);
			fs.mkdirSync(packageDir, { recursive: true });
			fs.writeFileSync(
				path.join(packageDir, 'package.json'),
				JSON.stringify({ name, version: '1.0.0', type: 'module', module: 'index.js' }),
			);
			fs.writeFileSync(path.join(packageDir, 'index.js'), `export const marker = '${name}';\n`);
		}

		function createApp(prefix: string, packages: string[]): string {
			const rootDir = createTempRoot(prefix);
			fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: prefix, type: 'module' }));
			for (const name of packages) writePackage(rootDir, name);
			return rootDir;
		}

		function writeSource(rootDir: string, file: string, source: string): string {
			const filePath = path.join(rootDir, file);
			fs.mkdirSync(path.dirname(filePath), { recursive: true });
			fs.writeFileSync(filePath, source);
			return filePath;
		}

		/** Holds the first `bundle()` call that `matches` once it ran, until `release` is called. */
		function holdBundle(matches: (options: Parameters<BrowserBundleService['bundle']>[0]) => boolean) {
			const original = BrowserBundleService.prototype.bundle;
			let release: () => void = () => {};
			const gate = new Promise<void>((resolve) => {
				release = resolve;
			});
			let ran: () => void = () => {};
			const held = new Promise<void>((resolve) => {
				ran = resolve;
			});
			let holding = true;
			vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async function (
				this: BrowserBundleService,
				options,
			) {
				const result = await original.call(this, options);
				if (holding && matches(options)) {
					holding = false;
					ran();
					await gate;
				}
				return result;
			});
			return { held, release: () => release() };
		}

		it('serves a module Worker the vendor URL of a package it imports, which loads the package', async () => {
			const rootDir = createApp('dev-transform-worker-vendor', ['lib-a']);
			const worker = writeSource(
				rootDir,
				'src/workers/echo.worker.ts',
				"import { marker } from 'lib-a';\nself.postMessage(marker);\n",
			);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });

			const code = await (
				await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(worker)}`))
			)?.text();
			const vendorUrl = code?.match(/["'](\/assets\/vendors\/lib-a[^"']+)["']/u)?.[1];
			assert.ok(vendorUrl, code);
			const vendor = await server.tryHandleRequest(new Request(`http://localhost${vendorUrl}`));

			expect(vendor?.status).toBe(200);
			expect(await vendor?.text()).toMatch(/marker = ["']lib-a["']/u);
		});

		it.each([
			{ specifier: './child.ts', setup: () => {} },
			{ specifier: './child', setup: () => {} },
			{
				specifier: '@/child',
				setup: (rootDir: string) =>
					writeSource(rootDir, 'tsconfig.json', '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}'),
			},
			{
				specifier: '#app/child',
				setup: (rootDir: string) =>
					fs.writeFileSync(
						path.join(rootDir, 'package.json'),
						JSON.stringify({ name: 'app', type: 'module', imports: { '#app/*': './src/*.ts' } }),
					),
			},
		])(
			'serves an import $specifier of a module created after its importer compiled at the created module URL',
			async ({ specifier, setup }) => {
				/** The resolver returns real paths, so the root is the real one, outside any symlinked temp folder. */
				const rootDir = path.fromNative(fs.realpathSync(createApp('dev-transform-created-import', [])));
				setup(rootDir);
				const script = writeSource(
					rootDir,
					'src/app.script.ts',
					`import '${specifier}';\nexport const app = 1;\n`,
				);
				const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
				const server = new DevTransformServer({ appConfig: config });
				const serve = async () =>
					(
						await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`))
					)?.text();
				expect(await serve()).toContain(`"${specifier}"`);

				const child = writeSource(rootDir, 'src/child.ts', 'export const child = 1;\n');
				server.invalidateSource(child);

				expect(await serve()).toContain(`${DEV_TRANSFORM_URL_PREFIX}/child.js`);
			},
		);

		it('serves a script again once a vendor failure its rewrite hit has passed', async () => {
			const rootDir = createApp('dev-transform-rewrite-recovers', ['lib-a']);
			const script = writeSource(rootDir, 'src/app.script.ts', "export { marker } from 'lib-a';\n");
			let failing = true;
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({
				appConfig: config,
				contributors: [
					{
						getVendorBundlePlugins: async () => {
							if (failing) throw new Error('transient vendor plugin failure');
							return [];
						},
					},
				],
			});
			vi.spyOn(console, 'error').mockImplementation(() => {});
			const serve = () =>
				server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`));
			expect((await serve())?.status).toBe(500);

			failing = false;
			const failedAt = Date.now();
			vi.spyOn(Date, 'now').mockReturnValue(failedAt + 2_000);
			const recovered = await serve();

			expect(recovered?.status).toBe(200);
			expect(await recovered?.text()).toMatch(/\/assets\/vendors\/lib-a/u);
		});

		it('forgets what a deleted module compiled to, so a broken module created at its path is not served the old one', async () => {
			const rootDir = createApp('dev-transform-retired-path', []);
			const script = writeSource(rootDir, 'src/counter.script.ts', 'export const count = 1;\n');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const serve = () =>
				server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`));
			expect((await serve())?.status).toBe(200);

			fs.rmSync(script);
			server.invalidateSource(script);
			writeSource(rootDir, 'src/counter.script.ts', 'export const = ;\n');
			server.invalidateSource(script);
			vi.spyOn(console, 'error').mockImplementation(() => {});

			expect((await serve())?.status).toBe(500);
		});

		it('serves a save made while the module was rewritten, before the watcher reported it', async () => {
			const rootDir = createApp('dev-transform-save-mid-rewrite', []);
			const script = writeSource(rootDir, 'src/counter.script.ts', 'export const count = 1;\n');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const original = DevTransformBundler.prototype.rewriteCompiledModule;
			const rewriting = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			let calls = 0;
			vi.spyOn(DevTransformBundler.prototype, 'rewriteCompiledModule').mockImplementation(async function (
				this: DevTransformBundler,
				...args
			) {
				calls += 1;
				if (calls === 1) {
					rewriting.resolve();
					await release.promise;
				}
				return original.apply(this, args);
			});

			const response = server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`));
			await rewriting.promise;
			fs.writeFileSync(script, 'export const count = 2;\n');
			release.resolve();

			expect(await (await response)?.text()).toContain('count = 2');
		});

		it('forgets what a module served through a symlinked folder compiled to when its real path is reported deleted', async () => {
			const rootDir = path.fromNative(fs.realpathSync(createApp('dev-transform-retired-symlink', [])));
			const linked = path.join(rootDir, 'src', 'linked');
			fs.mkdirSync(path.join(rootDir, 'real'));
			fs.mkdirSync(path.join(rootDir, 'src'));
			fs.symlinkSync(path.join(rootDir, 'real'), linked, 'dir');
			const real = writeSource(rootDir, 'real/counter.script.ts', 'export const count = 1;\n');
			const throughLink = path.join(linked, 'counter.script.ts');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const serve = () =>
				server.tryHandleRequest(new Request(`http://localhost${server.registerModule(throughLink)}`));
			expect((await serve())?.status).toBe(200);

			fs.rmSync(real);
			server.invalidateSource(real);
			fs.writeFileSync(real, 'export const = ;\n');
			server.invalidateSource(real);
			vi.spyOn(console, 'error').mockImplementation(() => {});

			expect((await serve())?.status).toBe(500);
		});

		it('answers 404 for a module deleted while its first request compiled it', async () => {
			const rootDir = createApp('dev-transform-deleted-mid-compile', []);
			const script = writeSource(rootDir, 'src/counter.script.ts', 'export const count = 1;\n');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const compile = holdBundle((options) => options.lane === 'hmr');

			const response = server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`));
			await compile.held;
			fs.rmSync(script);
			server.invalidateSource(script);
			compile.release();

			const missing = await response;
			expect(missing?.status).toBe(404);
			const body = await missing?.text();
			expect(body).toContain('/src/counter.script.ts');
			expect(body).not.toContain(rootDir);
		});

		it('serves the package a watched input chose when the input changed while the compile ran', async () => {
			const rootDir = createApp('dev-transform-watched-mid-compile', ['lib-a', 'lib-b']);
			const choice = writeSource(rootDir, 'src/choice.txt', 'lib-a');
			const script = writeSource(rootDir, 'src/app.script.ts', 'export const app = 1;\n');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({
				appConfig: config,
				contributors: [
					{
						ownsModule: (sourcePath) => sourcePath === script,
						getModulePlugins: async () => [
							{
								name: 'imports-the-chosen-package',
								setup(build) {
									build.transform({ filter: /app\.script\.ts$/u }, () => {
										build.addWatchFile(choice);
										return `export { marker } from '${fs.readFileSync(choice, 'utf8')}';\n`;
									});
								},
							},
						],
					},
				],
			});
			const compile = holdBundle((options) => options.lane === 'hmr');

			const response = server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`));
			await compile.held;
			fs.writeFileSync(choice, 'lib-b');
			server.invalidateSource(choice);
			compile.release();

			expect(await (await response)?.text()).toMatch(/assets\/vendors\/lib-b/u);
		});

		it('builds the package an edit adds to a crawled closure while its vendor build ran, before the crawl resolves', async () => {
			const rootDir = createApp('dev-transform-closure-mid-build', ['lib-a', 'lib-b']);
			const script = writeSource(rootDir, 'src/app.script.ts', "import './child.ts';\nexport const app = 1;\n");
			const child = writeSource(rootDir, 'src/child.ts', "export { marker } from 'lib-a';\n");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			await server.warmupBrowserGraph({ entryFiles: [] });
			const vendorBuild = holdBundle((options) => options.lane === 'build');
			const bundle = vi.mocked(BrowserBundleService.prototype.bundle);

			const ensuring = server.ensureBrowserGraph([{ path: script }]);
			await vendorBuild.held;
			fs.writeFileSync(child, "export { marker } from 'lib-b';\n");
			server.invalidateSource(child);
			vendorBuild.release();
			await ensuring;

			const vendorEntries = bundle.mock.calls
				.filter(([options]) => options.lane === 'build')
				.flatMap(([options]) => Object.values(options.entrypoints as Record<string, string>));
			expect(vendorEntries.some((entry) => entry.includes('/node_modules/lib-b/'))).toBe(true);
		});
	});
});
