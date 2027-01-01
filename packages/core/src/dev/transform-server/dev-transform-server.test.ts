import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { parseSync } from 'oxc-parser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { DEV_CURRENT_MODULE_HEADER } from '../../hmr/dev-recovery-events.ts';
import { withGraphVersion } from '../../hmr/hmr-asset-paths.ts';
import { DEV_TRANSFORM_URL_PREFIX } from './dev-transform-url.ts';
import { resolveBarePackageBrowserEntry } from '../../plugins/tsconfig-import-resolver.ts';
import { getBuildReach } from '../../build/rolldown/build-reach.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { createForeignBoundaryPlugin } from '../../build/browser-graph/foreign-boundary-plugin.ts';
import { foreignBoundaryVariant } from '../../build/browser-graph/foreign-boundary.ts';
import { createForeignModuleReader } from '../../build/browser-graph/foreign-module.ts';
import { DevTransformBundler } from './dev-transform-bundler.ts';
import { DevTransformServer, type DevTransformServerOptions } from './dev-transform-server.ts';
import { appLogger } from '../../global/app-logger.ts';
import { BASE_PATH_ENV } from '../../utils/base-path.ts';
import { DevTransformVendorRegistry, VendorGraphUnsettledError } from './dev-transform-vendor-registry.ts';
import { requireBuildQueue } from '../../build/runtime/build-queue.ts';
import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import { BuildInputDependencyIndex } from '../../build/cache/build-input-dependency-index.ts';
import { Processor } from '../../plugins/processor.ts';
import { ScopingProcessor } from '../../__fixtures__/stylesheets/scoping-processor.ts';
import { testIntegration } from '../../__fixtures__/test-integration.ts';
import type { IntegrationPlugin } from '../../plugins/integration-plugin.ts';
import { StringMarkupRenderer } from '../../route-renderer/orchestration/string-markup-renderer.ts';
import type { DevTransformBundleContributor, DevTransformFileAccess } from './types.ts';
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

	it('refuses a module whose compile moves the vendor graph, and serves it once the graph is stable', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-graph-move')));
		fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
		const lib = path.join(rootDir, 'node_modules', 'chunked-lib');
		fs.mkdirSync(lib, { recursive: true });
		fs.writeFileSync(
			path.join(lib, 'package.json'),
			JSON.stringify({
				name: 'chunked-lib',
				version: '1.0.0',
				type: 'module',
				exports: { '.': './index.js', './hooks': './hooks.js' },
			}),
		);
		fs.writeFileSync(path.join(lib, 'shared.js'), "export const context = { marker: 'chunked-shared-code' };\n");
		fs.writeFileSync(
			path.join(lib, 'index.js'),
			"import { context } from './shared.js';\nexport const providerContext = context;\n",
		);
		fs.writeFileSync(
			path.join(lib, 'hooks.js'),
			"import { context } from './shared.js';\nexport const hookContext = context;\n",
		);
		const first = path.join(rootDir, 'src/first.script.ts');
		const second = path.join(rootDir, 'src/second.script.ts');
		fileSystem.write(first, "export { providerContext } from 'chunked-lib';");
		fileSystem.write(second, "export { hookContext } from 'chunked-lib/hooks';");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const get = async (file: string) =>
			(await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(file)}`)))!;

		expect(await (await get(first)).text()).toContain('/assets/vendors/');
		const moved = await get(second);

		expect(moved.status).toBe(409);
		expect(await moved.text()).not.toContain('/assets/vendors/');
		const stable = await get(second);
		expect(stable.status).toBe(200);
		expect(await stable.text()).toContain('/assets/vendors/');
	});

	it('checks for an install on a built asset request under the Base Path', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-base-path-install')));
		fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
		vi.stubEnv(BASE_PATH_ENV, '');
		const config = await finalizeEcoPagesConfig({ rootDir, basePath: '/sub', integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const info = vi.spyOn(appLogger, 'info').mockImplementation(() => appLogger);

		fs.writeFileSync(path.join(rootDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
		vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000);
		await server.tryHandleRequest(new Request('http://localhost/sub/assets/app.css'));

		expect(info).toHaveBeenCalledWith(expect.stringContaining('Installed packages changed'));
	});

	it('builds an entry that failed alone again when an install fixed it, on the next resolution for a document', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-install-retry')));
		fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
		const writePackage = (name: string, files: Record<string, string>) => {
			const dir = path.join(rootDir, 'node_modules', name);
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(
				path.join(dir, 'package.json'),
				JSON.stringify({ name, version: '1.0.0', type: 'module', module: 'index.js' }),
			);
			for (const [file, contents] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), contents);
		};
		writePackage('good-lib', { 'index.js': 'export const good = 1;\n' });
		writePackage('bad-lib', { 'index.js': "export { value } from './missing.js';\n" });
		const importer = path.join(rootDir, 'src/importer.ts');
		fileSystem.write(importer, 'export {};\n');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });
		const [, bad] = await Promise.allSettled([
			server.resolveImportUrl('good-lib', importer),
			server.resolveImportUrl('bad-lib', importer),
		]);
		expect(bad.status).toBe('rejected');

		fs.writeFileSync(path.join(rootDir, 'node_modules/bad-lib/missing.js'), 'export const value = 1;\n');
		fs.writeFileSync(path.join(rootDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
		vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000);

		expect(await server.resolveImportUrl('bad-lib', importer)).toMatch(/\/assets\/vendors\/bad-lib\./u);
	});

	describe('a vendor request that the graph moves under', () => {
		async function createServer() {
			const rootDir = createTempRoot('dev-transform-vendor-final-gate');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const moveGraphDuring = (answer: () => Promise<Response | null>) =>
				vi
					.spyOn(DevTransformVendorRegistry.prototype, 'tryHandleVendorRequest')
					.mockImplementation(async function (this: DevTransformVendorRegistry) {
						const response = await answer();
						(this as unknown as { graphChanges: number }).graphChanges += 1;
						return response;
					});
			const request = () =>
				server.tryHandleRequest(new Request('http://localhost/assets/vendors/lib.12345678.js'));
			return { server, moveGraphDuring, request };
		}

		it('answers a lookup that found nothing with the refusal of the new graph, not a miss that falls through to routing', async () => {
			const { moveGraphDuring, request } = await createServer();
			moveGraphDuring(async () => null);

			expect((await request())?.status).toBe(409);
		});

		it('refuses an error the awaited body of which belongs to the graph that moved, and records nothing', async () => {
			const { server, moveGraphDuring, request } = await createServer();
			moveGraphDuring(async () => new Response('Vendor prebundle failed for lib', { status: 500 }));

			expect((await request())?.status).toBe(409);
			expect(server.getFailureMessages()).toEqual([]);
		});

		it('records the error of a graph that stayed put', async () => {
			const { server, request } = await createServer();
			vi.spyOn(DevTransformVendorRegistry.prototype, 'tryHandleVendorRequest').mockResolvedValue(
				new Response('Vendor prebundle failed for lib', { status: 500 }),
			);

			expect((await request())?.status).toBe(500);
			expect(server.getFailureMessages()).toEqual(['Vendor prebundle failed for lib']);
		});
	});

	describe('the recovery endpoints of a dev document', () => {
		async function createServer() {
			const rootDir = createTempRoot('dev-transform-recovery');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const get = (url: string) => server.tryHandleRequest(new Request(`http://localhost${url}`));
			return { rootDir, server, get };
		}

		it('answers the version a document rendered now holds, whatever version the request names, uncached', async () => {
			const { server, get } = await createServer();

			const response = await get(`${DEV_TRANSFORM_URL_PREFIX}/@build?g=earlier.0`);

			expect(response?.status).toBe(200);
			expect(await response?.text()).toBe(server.getVendorGraphVersion());
			expect(response?.headers.get('Cache-Control')).toContain('no-store');
		});

		it('asks again what a linked package reaches once a file changes', async () => {
			const { rootDir, server } = await createServer();
			const panel = path.join(path.fromNative(fs.realpathSync(rootDir)), 'panel.js');
			const reaches = getBuildReach(['node'], ['.css']).reaches;
			fileSystem.write(panel, 'export const label = 1;');
			expect(reaches(panel)).toBe(false);

			fileSystem.write(panel, "import './panel.css';\nexport const label = 1;");
			fileSystem.write(path.join(rootDir, 'panel.css'), '');
			server.invalidateSource(panel);

			expect(reaches(panel)).toBe(true);
		});

		it('says whether a URL names an outdated graph or module version', async () => {
			const { rootDir, server, get } = await createServer();
			const page = path.join(rootDir, 'page.ts');
			const panel = path.join(rootDir, 'panel.ts');
			fileSystem.write(page, "export const open = () => import('./panel.ts');");
			fileSystem.write(panel, 'export const label = 1;');
			const code = await (await get(server.registerModule(page)))!.text();
			const panelUrl = /import\(["']([^"']+)["']\)/u.exec(code)![1]!;
			const ask = async (url: string) =>
				(await get(`${DEV_TRANSFORM_URL_PREFIX}/@build?url=${encodeURIComponent(url)}`))?.status;
			expect((await get(panelUrl))?.status).toBe(200);
			expect(await ask(panelUrl)).toBe(200);

			fileSystem.write(panel, 'export const label = 2;');
			server.invalidateSource(panel);

			expect((await get(panelUrl))?.status).toBe(409);
			expect(await ask(panelUrl)).toBe(409);
			expect(await ask('/assets/vendors/lib.js?g=earlier.0')).toBe(409);
		});

		it('names the URL an outdated module has now, unless the page is of an earlier graph', async () => {
			const { rootDir, server, get } = await createServer();
			const panel = path.join(rootDir, 'panel.ts');
			fileSystem.write(panel, 'export const label = 1;');
			const moduleUrl = server.registerModule(panel);
			await get(moduleUrl);
			const graph = server.getVendorGraphVersion();
			const outdated = withGraphVersion(server.getModuleUrl(moduleUrl)!, graph);
			fileSystem.write(panel, 'export const label = 2;');
			server.invalidateSource(panel);
			const ask = async (url: string) =>
				(await get(`${DEV_TRANSFORM_URL_PREFIX}/@build?url=${encodeURIComponent(url)}`))!.headers.get(
					DEV_CURRENT_MODULE_HEADER,
				);

			const current = await ask(outdated);

			expect(current).not.toBe(outdated);
			expect(await (await get(current!))!.text()).toContain('label = 2');
			expect(await ask(outdated.replace(graph, 'earlier.0'))).toBeNull();
		});

		it('serves the recovery script to a document of any version, as a classic script, uncached', async () => {
			const { get } = await createServer();

			const response = await get(`${DEV_TRANSFORM_URL_PREFIX}/@recover.js?g=earlier.0`);

			expect(response?.status).toBe(200);
			expect(response?.headers.get('Content-Type')).toBe('application/javascript');
			expect(response?.headers.get('Cache-Control')).toContain('no-store');
			expect(await response?.text()).toContain("addEventListener('error'");
		});
	});

	describe('a request whose vendor graph moves while it is answered', () => {
		async function createRequest(source: string) {
			const rootDir = createTempRoot('dev-transform-gate');
			const sourcePath = path.join(rootDir, 'src', 'index.ts');
			fileSystem.write(sourcePath, source);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const onTransformError = vi.fn();
			const onModuleDependencies = vi.fn();
			const server = new DevTransformServer({ appConfig: config, onTransformError, onModuleDependencies });
			let version = 'p.1';
			vi.spyOn(DevTransformVendorRegistry.prototype, 'graphVersion', 'get').mockImplementation(() => version);
			const moveGraph = () => {
				version = 'p.2';
			};
			const requestAtFirstVersion = () =>
				server.tryHandleRequest(new Request(`http://localhost${server.registerModule(sourcePath)}?g=p.1`));
			return { server, sourcePath, onTransformError, onModuleDependencies, moveGraph, requestAtFirstVersion };
		}

		it('refuses a compile error and records no failure', async () => {
			const { server, onTransformError, moveGraph, requestAtFirstVersion } =
				await createRequest('export const a = ;');
			vi.spyOn(DevTransformBundler.prototype, 'compileModule').mockImplementation(async () => {
				moveGraph();
				throw new Error('broken build');
			});

			const response = await requestAtFirstVersion();

			expect(response?.status).toBe(409);
			expect(onTransformError).not.toHaveBeenCalled();
			expect(server.getFailureMessages()).toEqual([]);
		});

		it('refuses a source deleted meanwhile with 409, not 404', async () => {
			const { sourcePath, moveGraph, requestAtFirstVersion } = await createRequest('export const a = 1;');
			vi.spyOn(DevTransformBundler.prototype, 'compileModule').mockImplementation(async () => {
				fs.rmSync(sourcePath);
				moveGraph();
				return { code: 'export const a = 1;', inputs: [sourcePath], plugins: [] };
			});

			const response = await requestAtFirstVersion();

			expect(response?.status).toBe(409);
		});

		it('reports no dependencies of a module it refuses', async () => {
			const { onModuleDependencies, moveGraph, requestAtFirstVersion } =
				await createRequest('export const a = 1;');
			const compile = DevTransformBundler.prototype.compileModule;
			vi.spyOn(DevTransformBundler.prototype, 'compileModule').mockImplementation(async function (
				this: DevTransformBundler,
				...args
			) {
				const compiled = await compile.apply(this, args);
				moveGraph();
				return compiled;
			});

			const response = await requestAtFirstVersion();

			expect(response?.status).toBe(409);
			expect(onModuleDependencies).not.toHaveBeenCalled();
		});

		it('refuses a module whose vendor build resets kept discarding past the bound, and records no failure', async () => {
			const { server, sourcePath, onTransformError, requestAtFirstVersion } = await createRequest(
				"import { marker } from 'busy-lib'; export { marker };",
			);
			writeFixturePackage(path.join(path.dirname(sourcePath), '..'), 'busy-lib', 'export const marker = 1;\n');
			vi.spyOn(DevTransformVendorRegistry.prototype, 'resolveVendorImport').mockRejectedValue(
				new VendorGraphUnsettledError(),
			);

			const response = await requestAtFirstVersion();

			expect(response?.status).toBe(409);
			expect(onTransformError).not.toHaveBeenCalled();
			expect(server.getFailureMessages()).toEqual([]);
		});

		it('refuses a request for a module of an earlier graph before looking the module up', async () => {
			const { server } = await createRequest('export const a = 1;');

			const response = await server.tryHandleRequest(
				new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/removed.ts?v=3&g=p.0`),
			);

			expect(response?.status).toBe(409);
		});
	});

	describe('a document of an earlier vendor graph', () => {
		async function createMovedGraph() {
			const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-graph-generation')));
			fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
			const lib = path.join(rootDir, 'node_modules', 'chunked-lib');
			fs.mkdirSync(lib, { recursive: true });
			fs.writeFileSync(
				path.join(lib, 'package.json'),
				JSON.stringify({
					name: 'chunked-lib',
					version: '1.0.0',
					type: 'module',
					exports: { '.': './index.js', './hooks': './hooks.js' },
				}),
			);
			fs.writeFileSync(
				path.join(lib, 'shared.js'),
				"export const context = { marker: 'chunked-shared-code' };\n",
			);
			fs.writeFileSync(
				path.join(lib, 'index.js'),
				"import { context } from './shared.js';\nexport const providerContext = context;\n",
			);
			fs.writeFileSync(
				path.join(lib, 'hooks.js'),
				"import { context } from './shared.js';\nexport const hookContext = context;\n",
			);
			const first = path.join(rootDir, 'src/first.script.ts');
			const second = path.join(rootDir, 'src/second.script.ts');
			const helper = path.join(rootDir, 'src/helper.ts');
			fileSystem.write(helper, 'export const helper = 1;');
			fileSystem.write(
				first,
				"import { helper } from './helper.ts';\nexport { providerContext } from 'chunked-lib';\nexport { helper };",
			);
			fileSystem.write(second, "export { hookContext } from 'chunked-lib/hooks';");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });
			const request = (url: string) => server.tryHandleRequest(new Request(`http://localhost${url}`));
			const firstUrl = server.registerModule(first);
			const secondUrl = server.registerModule(second);
			const firstResponse = (await request(firstUrl))!;
			const oldVersion = server.getVendorGraphVersion();
			const firstCode = await firstResponse.text();
			expect((await request(secondUrl))!.status).toBe(409);
			expect(server.getVendorGraphVersion()).not.toBe(oldVersion);
			return { server, request, firstUrl, secondUrl, firstCode, oldVersion };
		}

		it('stamps every module and vendor URL a served module imports with the graph version it was served at', async () => {
			const rootDir = createTempRoot('dev-transform-graph-stamp');
			const script = path.join(rootDir, 'src/example.script.ts');
			fileSystem.write(path.join(rootDir, 'src/helper.ts'), 'export const helper = 1;');
			fileSystem.write(
				script,
				"import { helper } from './helper.ts';\nexport { helper };\nexport const lazy = () => import('./helper.ts');",
			);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config });

			const code = await (await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(script)}`),
			))!.text();

			const version = server.getVendorGraphVersion();
			const specifiers = [...code.matchAll(/from "([^"]+)"|import\("([^"]+)"\)/gu)].map(
				(match) => match[1] ?? match[2],
			);
			expect(specifiers.length).toBe(2);
			for (const specifier of specifiers)
				expect(new URL(specifier, 'http://localhost').searchParams.get('g')).toBe(version);
		});

		it('refuses a dynamic import of a module after the graph moved', async () => {
			const { request, firstUrl, oldVersion } = await createMovedGraph();

			const stale = (await request(`${firstUrl}?g=${oldVersion}`))!;

			expect(stale.status).toBe(409);
			expect(await stale.text()).not.toContain('/assets/vendors/');
		});

		it('refuses a vendor file that a module served before the move imports', async () => {
			const { request, firstCode } = await createMovedGraph();
			const vendorUrl = /"(\/assets\/vendors\/[^"]+)"/u.exec(firstCode)?.[1];
			expect(vendorUrl).toBeDefined();

			expect((await request(vendorUrl!))!.status).toBe(409);
		});

		it('serves a module and its vendor files to a document of the current graph', async () => {
			const { server, request, secondUrl } = await createMovedGraph();
			const version = server.getVendorGraphVersion();

			const current = (await request(`${secondUrl}?g=${version}`))!;
			const code = await current.text();
			expect(current.status).toBe(200);
			const vendorUrl = /"(\/assets\/vendors\/[^"]+)"/u.exec(code)?.[1];
			expect(vendorUrl).toContain(`g=${version}`);
			expect((await request(vendorUrl!))!.status).toBe(200);
		});
	});

	/** Serves `script` and evaluates it, with each module it imports served and evaluated in turn. */
	async function evaluateServed(server: DevTransformServer, script: string): Promise<Record<string, unknown>> {
		const get = async (url: string) => {
			const response = await server.tryHandleRequest(new Request(new URL(url, 'http://localhost')));
			expect(response?.status).toBe(200);
			return response!.text();
		};
		const load = async (url: string): Promise<string> => {
			let code = await get(url);
			for (const [, imported] of code.matchAll(/["'](\/assets\/__eco_dev__\/[^"']+)["']/g)) {
				code = code.replaceAll(imported!, await load(imported!));
			}
			return `data:text/javascript,${encodeURIComponent(code)}`;
		};
		return import(/* @vite-ignore */ await load(server.registerModule(script)));
	}

	it('serves a named import of a project .cjs module from its module.exports', async () => {
		const rootDir = createTempRoot('dev-transform-project-cjs');
		const script = path.join(rootDir, 'src/example.script.ts');
		fileSystem.write(
			script,
			"import legacy, { greeting } from './legacy.cjs';\nexport const read = { greeting, same: legacy.greeting === greeting };",
		);
		fileSystem.write(path.join(rootDir, 'src/legacy.cjs'), "module.exports = { greeting: 'hello' };");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });

		const module = await evaluateServed(new DevTransformServer({ appConfig: config }), script);

		expect(module.read).toEqual({ greeting: 'hello', same: true });
	});

	it('serves two modules that differ only in their extension at URLs of their own', async () => {
		const rootDir = createTempRoot('dev-transform-same-basename');
		const script = path.join(rootDir, 'src/example.script.ts');
		fileSystem.write(
			script,
			"import { from as ts } from './twin.ts';\nimport { from as tsx } from './twin.tsx';\nexport const read = [ts, tsx];",
		);
		fileSystem.write(path.join(rootDir, 'src/twin.ts'), "export const from = 'ts';");
		fileSystem.write(path.join(rootDir, 'src/twin.tsx'), "export const from = 'tsx';");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const server = new DevTransformServer({ appConfig: config });

		expect(server.registerModule(path.join(rootDir, 'src/twin.ts'))).not.toBe(
			server.registerModule(path.join(rootDir, 'src/twin.tsx')),
		);
		expect((await evaluateServed(server, script)).read).toEqual(['ts', 'tsx']);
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

	it('serves the foreign boundaries of a shared module again after an edit to the foreign file they come from', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-variant-inputs')));
		const barrel = path.join(rootDir, 'src', 'cards.ts');
		const card = path.join(rootDir, 'src', 'card.other.tsx');
		const component =
			"import { eco } from '@ecopages/core';\nexport const Card = eco.component({ render: () => '' });\n";
		fileSystem.write(barrel, "export * from './card.other.tsx';\n");
		fileSystem.write(card, component);
		const integrationOf = (file: string) => (file.endsWith('.other.tsx') ? 'other' : undefined);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const index = new BuildInputDependencyIndex();
		const server = new DevTransformServer({
			appConfig: config,
			contributors: [
				{
					ownsModule: (_file, variant) => variant === foreignBoundaryVariant('zest'),
					getModulePlugins: async () => [
						createForeignBoundaryPlugin({
							boundary: { integration: 'zest', module: '@ecopages/core/client' },
							projectRoot: rootDir,
							isForeignFile: (file) => integrationOf(file) !== undefined,
							foreignModuleOf: createForeignModuleReader({ rootDir, integrationOf }),
							graphOf: () => ({ owns: () => false, shares: () => true }),
						}),
					],
				},
			],
			onModuleDependencies: (modulePath, dependencies) =>
				index.register({ consumer: 'entrypoint', key: modulePath }, [modulePath, ...dependencies]),
		});
		const url = `${server.registerModule(barrel)}?eco-variant=${foreignBoundaryVariant('zest')}`;
		const request = async () => (await server.tryHandleRequest(new Request(`http://localhost${url}`)))?.text();

		expect(await request()).not.toContain('Badge');
		fileSystem.write(card, `${component}export const Badge = eco.component({ render: () => '' });\n`);
		expect(index.resolveKeys('entrypoint', card)).toContain(barrel);
		for (const modulePath of index.resolveKeys('entrypoint', card)) server.invalidateSource(modulePath);

		expect(await request()).toContain('Badge');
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

	it('gives the importers of a module that inlines a Processor’s data a new URL when the data changes, though no source does', async () => {
		const rootDir = createTempRoot('dev-transform-plugin-data-url');
		const pagePath = path.join(rootDir, 'src', 'page.ts');
		const postsPath = path.join(rootDir, 'src', 'posts.ts');
		const generatedPath = path.join(rootDir, '.eco', 'cache', 'posts.ts');
		fileSystem.write(pagePath, "import { entries } from './posts.ts';\nexport const page = entries;\n");
		fileSystem.write(postsPath, "export { entries } from 'virtual:posts';");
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
		const get = async (url: string) =>
			(await server.tryHandleRequest(new Request(new URL(url, 'http://localhost'))))!;
		const pageUrl = server.registerModule(pagePath);
		const readPostsUrl = async () =>
			/["']([^"']*posts\.ts\?v=[^"']+)["']/.exec(await (await get(pageUrl)).text())![1]!;

		const before = await readPostsUrl();
		expect(await (await get(before)).text()).not.toContain('created-post');
		fileSystem.write(generatedPath, 'export const entries = ["first-post", "created-post"];');
		server.markPluginModulesStale(['app-posts']);

		const after = await readPostsUrl();
		expect(after).not.toBe(before);
		expect(await (await get(after)).text()).toContain('created-post');
	});

	describe('a module whose imports inline a Processor’s data', () => {
		async function createChain(prefix: string) {
			const rootDir = createTempRoot(prefix);
			const pagePath = path.join(rootDir, 'src', 'page.ts');
			const barrelPath = path.join(rootDir, 'src', 'barrel.ts');
			const postsPath = path.join(rootDir, 'src', 'posts.ts');
			const generatedPath = path.join(rootDir, '.eco', 'cache', 'posts.ts');
			fileSystem.write(pagePath, "import { entries } from './barrel.ts';\nexport const page = entries;\n");
			fileSystem.write(barrelPath, "export { entries } from './posts.ts';");
			fileSystem.write(postsPath, "export { entries } from 'virtual:posts';");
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
			const get = async (url: string) =>
				(await server.tryHandleRequest(new Request(new URL(url, 'http://localhost'))))!;
			const importOf = (code: string, name: string) =>
				new RegExp(`["']([^"']*${name}\\.ts\\?v=[^"']+)["']`, 'u').exec(code)![1]!;
			const addPost = (name = 'created-post') => {
				fileSystem.write(generatedPath, `export const entries = ["first-post", "${name}"];`);
				server.markPluginModulesStale(['app-posts']);
			};
			return { server, get, importOf, addPost, pagePath, barrelPath };
		}

		it('gives an importer of an importer a new URL when the data changes, though neither source does', async () => {
			const { server, get, importOf, addPost, pagePath } = await createChain('dev-transform-chain');
			const pageUrl = server.registerModule(pagePath);
			const barrelBefore = importOf(await (await get(pageUrl)).text(), 'barrel');
			const postsBefore = importOf(await (await get(barrelBefore)).text(), 'posts');

			addPost();

			const barrelAfter = importOf(await (await get(pageUrl)).text(), 'barrel');
			expect(barrelAfter).not.toBe(barrelBefore);
			const postsAfter = importOf(await (await get(barrelAfter)).text(), 'posts');
			expect(postsAfter).not.toBe(postsBefore);
			expect(await (await get(postsAfter)).text()).toContain('created-post');
		});

		it('does not serve a request the rewrite another request started from older versions', async () => {
			const { server, get, importOf, addPost, pagePath, barrelPath } =
				await createChain('dev-transform-chain-race');
			const barrelUrl = server.registerModule(barrelPath);
			server.registerModule(pagePath);
			const postsBefore = importOf(await (await get(barrelUrl)).text(), 'posts');
			const started = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const rewrite = DevTransformBundler.prototype.rewriteCompiledModule;
			let calls = 0;
			vi.spyOn(DevTransformBundler.prototype, 'rewriteCompiledModule').mockImplementation(function (
				this: DevTransformBundler,
				...args
			) {
				calls += 1;
				if (calls > 1) return rewrite.apply(this, args);
				const rewriting = rewrite.apply(this, args);
				started.resolve();
				return release.promise.then(() => rewriting);
			});

			addPost();
			const first = get(barrelUrl);
			await started.promise;
			addPost('later-post');
			const second = get(barrelUrl);
			release.resolve();

			const responses = await Promise.all([first, second]);
			const latest = importOf(await (await get(barrelUrl)).text(), 'posts');
			expect(latest).not.toBe(postsBefore);
			for (const response of responses) {
				expect(importOf(await response.text(), 'posts')).toBe(latest);
			}
			expect(await (await get(latest)).text()).toContain('later-post');
		});

		it('names a Page module with one version whether its hydration or a script that imports it names it', async () => {
			const { server, get, importOf, addPost, pagePath } = await createChain('dev-transform-page-version');
			const scriptPath = path.join(path.dirname(pagePath), 'page.script.ts');
			fileSystem.write(scriptPath, "import './page.ts';");
			const scriptUrl = server.registerModule(scriptPath);
			const hydration = () => server.resolveImportUrl(pagePath, pagePath);

			for (const step of ['before', 'after']) {
				if (step === 'after') addPost();
				const imported = importOf(await (await get(scriptUrl)).text(), 'page');
				expect(await hydration()).toBe(imported);
			}
		});
	});

	describe('the version a module URL names', () => {
		async function createGraph(
			prefix: string,
			files: Record<string, string>,
			options: Omit<DevTransformServerOptions, 'appConfig'> = {},
		) {
			const rootDir = createTempRoot(prefix);
			for (const [name, content] of Object.entries(files))
				fileSystem.write(path.join(rootDir, 'src', name), content);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config, ...options });
			const at = (name: string) => path.join(rootDir, 'src', name);
			const get = async (url: string) =>
				(await server.tryHandleRequest(new Request(new URL(url, 'http://localhost'))))!;
			const importOf = (code: string, name: string) =>
				new RegExp(`["']([^"']*${name}\\.[a-z]+\\?v=[^"']+)["']`, 'u').exec(code)![1]!;
			return { server, get, importOf, at, rootDir };
		}

		/** Compiles `GREETING` to what `transform` makes of the text of `file`, which it watches, or of `''` with none. */
		function inlineGreeting(
			transform: (text: string) => string,
			file?: () => string,
		): DevTransformBundleContributor {
			return {
				ownsModule: () => true,
				getModulePlugins: async () => [
					{
						name: 'inline-greeting',
						setup(build) {
							build.transform({ filter: /page\.ts$/ }, (code) => {
								if (file) build.addWatchFile(file());
								const text = file ? fs.readFileSync(file(), 'utf8') : '';
								return code.replace('GREETING', JSON.stringify(transform(text)));
							});
						},
					},
				],
			};
		}

		it('changes for a module whose stylesheet is reported changed, as an edit to its @import partial reports it', async () => {
			const { server, get, importOf, at } = await createGraph('dev-transform-stylesheet-leaf', {
				'page.ts': "import { styles } from './barrel.ts';\nexport const page = styles;\n",
				'barrel.ts': "import css from './styles.css';\nexport const styles = css;\n",
				'styles.css': '.card { color: red; }\n',
			});
			const pageUrl = server.registerModule(at('page.ts'));
			const barrelBefore = importOf(await (await get(pageUrl)).text(), 'barrel');
			const unrelatedBefore = importOf(await (await get(barrelBefore)).text(), 'styles');

			server.invalidateSource(at('styles.css'));

			const barrelAfter = importOf(await (await get(pageUrl)).text(), 'barrel');
			expect(barrelAfter).not.toBe(barrelBefore);
			expect(importOf(await (await get(barrelAfter)).text(), 'styles')).not.toBe(unrelatedBefore);
		});

		it('rewrites again when a module it imports changed after the crawl that versioned it', async () => {
			const { server, at } = await createGraph('dev-transform-rewrite-stale-crawl', {
				'm.ts': 'export const m = 1;\n',
			});
			const original = DevTransformBundler.prototype.rewriteImports;
			let calls = 0;
			vi.spyOn(DevTransformBundler.prototype, 'rewriteImports').mockImplementation(async function (
				this: DevTransformBundler,
				...args
			) {
				calls += 1;
				const result = await original.apply(this, args);
				if (calls === 1) server.invalidateSource(at('m.ts'));
				return result;
			});

			const code = await server.rewriteImports("import './m.ts';\n", at('importer.ts'));

			const current = server.getModuleUrl(server.registerModule(at('m.ts')));
			expect(calls).toBe(2);
			expect(code).toContain(current);
		});

		it('refuses a held request for an earlier version of a cycle after two edits, and serves the current one', async () => {
			const { server, get, importOf, at } = await createGraph('dev-transform-held-cycle', {
				'page.ts': "import { barrel } from './barrel.ts';\nexport const page = () => barrel;\n",
				'barrel.ts': "import { page } from './page.ts';\nexport const barrel = () => page;\n",
			});
			const entry = server.registerModule(at('page.ts'));
			const barrelV1 = importOf(await (await get(entry)).text(), 'barrel');
			const pageV1 = importOf(await (await get(barrelV1)).text(), 'page');
			const started = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const rewrite = DevTransformBundler.prototype.rewriteCompiledModule;
			let calls = 0;
			vi.spyOn(DevTransformBundler.prototype, 'rewriteCompiledModule').mockImplementation(function (
				this: DevTransformBundler,
				...args
			) {
				calls += 1;
				if (calls > 1) return rewrite.apply(this, args);
				const rewriting = rewrite.apply(this, args);
				started.resolve();
				return release.promise.then(() => rewriting);
			});

			fileSystem.write(
				at('barrel.ts'),
				"import { page } from './page.ts';\nexport const barrel = () => [page, 1];\n",
			);
			server.invalidateSource(at('barrel.ts'));
			const held = get(pageV1);
			await started.promise;
			fileSystem.write(
				at('barrel.ts'),
				"import { page } from './page.ts';\nexport const barrel = () => [page, 2];\n",
			);
			server.invalidateSource(at('barrel.ts'));
			release.resolve();

			const refused = await held;
			const barrelV3 = importOf(await (await get(entry)).text(), 'barrel');
			const pageV3 = importOf(await (await get(barrelV3)).text(), 'page');
			const current = await get(pageV3);
			expect(refused.status).toBe(409);
			expect(pageV3).not.toBe(pageV1);
			expect(current.status).toBe(200);
			expect(importOf(await current.text(), 'barrel')).toBe(barrelV3);
		});

		it('links a cold tab to the last good code of a module of a cycle whose compile fails, at one URL for each module', async () => {
			const { server, get, importOf, at } = await createGraph('dev-transform-failed-cycle-cold', {
				'page.ts': "import { barrel } from './barrel.ts';\nexport const page = () => barrel;\n",
				'barrel.ts': "import { page } from './page.ts';\nexport const barrel = () => page;\n",
			});
			const entry = server.registerModule(at('page.ts'));
			const barrelV1 = importOf(await (await get(entry)).text(), 'barrel');
			const pageV1 = importOf(await (await get(barrelV1)).text(), 'page');
			fileSystem.write(at('page.ts'), 'export const page = ;\n');
			server.invalidateSource(at('page.ts'));

			const pageV2 = await server.resolveImportUrl(at('page.ts'), at('page.ts'));
			const page = await get(pageV2);
			const barrel = await get(importOf(await page.text(), 'barrel'));

			expect(page.status).toBe(200);
			expect(barrel.status).toBe(200);
			expect(importOf(await barrel.text(), 'page')).toBe(pageV2);
			expect(pageV2).not.toBe(pageV1);
			expect((await get(pageV1)).status).toBe(409);
		});

		it('moves on again when a broken module is fixed, so the update imports a new instance', async () => {
			const { server, get, at } = await createGraph('dev-transform-failed-then-fixed', {
				'page.ts': 'export const page = 1;\n',
			});
			const entry = server.registerModule(at('page.ts'));
			expect((await get(entry)).status).toBe(200);
			fileSystem.write(at('page.ts'), 'export const page = ;\n');
			server.invalidateSource(at('page.ts'));
			const { moduleUrl: broken } = await server.resolveUpdate(entry);
			expect(await (await get(broken!)).text()).toContain('page = 1');

			fileSystem.write(at('page.ts'), 'export const page = 2;\n');
			server.invalidateSource(at('page.ts'));
			const { moduleUrl: fixed } = await server.resolveUpdate(entry);

			expect(fixed).not.toBe(broken);
			expect(await (await get(fixed!)).text()).toContain('page = 2');
			expect((await get(broken!)).status).toBe(409);
		});

		describe('while the source of a module does not compile', () => {
			it('serves the last good code of a module only the startup crawl compiled', async () => {
				const { server, get, at } = await createGraph('dev-transform-broken-unrequested', {
					'page.ts': 'export const page = 1;\n',
				});
				const entry = server.registerModule(at('page.ts'));
				await server.warmupBrowserGraph({ entryFiles: [at('page.ts')] });
				fileSystem.write(at('page.ts'), 'export const page = ;\n');
				server.invalidateSource(at('page.ts'));

				const response = await get(entry);

				expect(response.status).toBe(200);
				expect(await response.text()).toContain('page = 1');
				expect(server.getFailureMessages()).toEqual([expect.stringContaining('page.ts')]);
			});

			it('serves an import edited meanwhile at the URL the last good code of its importer names', async () => {
				const { server, get, importOf, at } = await createGraph('dev-transform-broken-importer', {
					'page.ts': "import { child } from './child.ts';\nexport const page = child;\n",
					'child.ts': 'export const child = 1;\n',
				});
				const entry = server.registerModule(at('page.ts'));
				await get(entry);
				fileSystem.write(at('page.ts'), 'export const page = ;\n');
				server.invalidateSource(at('page.ts'));
				await get(entry);
				fileSystem.write(at('child.ts'), 'export const child = 2;\n');
				server.invalidateSource(at('child.ts'));

				const page = await get(entry);
				const child = await get(importOf(await page.text(), 'child'));

				expect(child.status).toBe(200);
				expect(await child.text()).toContain('child = 2');
			});

			it('writes the vendor URLs of the graph as it is now into the last good code', async () => {
				const { server, get, at, rootDir } = await createGraph('dev-transform-broken-vendor-move', {
					'page.ts': "export { provider } from 'chunked-lib';\n",
					'other.ts': "export { hook } from 'chunked-lib/hooks';\n",
				});
				const library = {
					'package.json': JSON.stringify({
						name: 'chunked-lib',
						version: '1.0.0',
						type: 'module',
						exports: { '.': './index.js', './hooks': './hooks.js' },
					}),
					'shared.js': "export const context = { marker: 'shared' };\n",
					'index.js': "import { context } from './shared.js';\nexport const provider = context;\n",
					'hooks.js': "import { context } from './shared.js';\nexport const hook = context;\n",
				};
				for (const [name, source] of Object.entries(library))
					fileSystem.write(path.join(rootDir, 'node_modules/chunked-lib', name), source);
				const entry = server.registerModule(at('page.ts'));
				await get(entry);
				const before = server.getVendorGraphVersion();
				fileSystem.write(at('page.ts'), 'export const page = ;\n');
				server.invalidateSource(at('page.ts'));
				await get(entry);
				await server.ensureBrowserGraph([{ path: at('other.ts') }]);
				const now = server.getVendorGraphVersion();
				expect(now).not.toBe(before);

				const page = await get(entry);
				const vendorUrl = /["'](\/assets\/vendors\/chunked-lib[^"']+)["']/u.exec(await page.text())?.[1];

				expect(page.status).toBe(200);
				expect(new URL(vendorUrl!, 'http://localhost').searchParams.get('g')).toBe(now);
				expect((await get(vendorUrl!)).status).toBe(200);
			});

			it('serves the last good code when a save imports a package that is not installed', async () => {
				const { server, get, at } = await createGraph('dev-transform-broken-package', {
					'page.ts': 'export const page = 1;\n',
				});
				const entry = server.registerModule(at('page.ts'));
				await get(entry);
				fileSystem.write(at('page.ts'), "import 'not-installed';\nexport const page = 2;\n");
				server.invalidateSource(at('page.ts'));

				const response = await get(entry);

				expect(response.status).toBe(200);
				expect(await response.text()).toContain('page = 1');
				expect(server.getFailureMessages()).toEqual([expect.stringContaining('not-installed')]);
			});

			it('serves the last good code when a file a plugin inlined breaks it, and the fix of that file', async () => {
				let inlined = '';
				const watched: string[] = [];
				const { server, get, at } = await createGraph(
					'dev-transform-broken-inlined',
					{ 'page.ts': 'export const page = GREETING;\n', 'greeting.txt': 'before' },
					{
						contributors: [
							inlineGreeting(
								(text) => {
									if (text === 'broken') throw new Error('greeting.txt is broken');
									return text;
								},
								() => inlined,
							),
						],
						onInlinedInputs: (files) => watched.push(...files),
					},
				);
				inlined = at('greeting.txt');
				const entry = server.registerModule(at('page.ts'));
				await server.warmupBrowserGraph({ entryFiles: [at('page.ts')] });
				expect(watched.map((file) => path.basename(file))).toContain('greeting.txt');

				fileSystem.write(inlined, 'broken');
				server.invalidateSource(inlined);
				const broken = await get(entry);
				expect(broken.status).toBe(200);
				expect(await broken.text()).toContain('"before"');
				expect(server.getFailureMessages()).toEqual([expect.stringContaining('greeting.txt is broken')]);

				fileSystem.write(inlined, 'after');
				server.invalidateSource(inlined);
				expect(await (await get(entry)).text()).toContain('"after"');
				expect(server.getFailureMessages()).toEqual([]);
			});

			it('recovers a module that never compiled once the inlined file that broke it is fixed', async () => {
				let inlined = '';
				const watched: string[] = [];
				const { server, get, at, rootDir } = await createGraph(
					'dev-transform-first-compile-inlined',
					{ 'page.ts': 'export const page = GREETING;\n' },
					{
						contributors: [
							inlineGreeting(
								(text) => {
									if (text === 'broken') throw new Error('greeting.txt is broken');
									return text;
								},
								() => inlined,
							),
						],
						onInlinedInputs: (files) => watched.push(...files),
					},
				);
				inlined = path.join(rootDir, 'greeting.txt');
				fileSystem.write(inlined, 'broken');
				const entry = server.registerModule(at('page.ts'));
				expect((await get(entry)).status).toBe(500);
				expect(watched.map((file) => path.basename(file))).toContain('greeting.txt');
				const broken = server.getModuleUrl(entry);

				fileSystem.write(inlined, 'fixed');
				server.invalidateSource(inlined);

				const fixed = await get(entry);
				expect(fixed.status).toBe(200);
				expect(await fixed.text()).toContain('"fixed"');
				expect(server.getModuleUrl(entry)).not.toBe(broken);
			});

			it('is worth the update of a save a request noticed while an earlier one was announced', async () => {
				const { server, get, at } = await createGraph('dev-transform-noticed-save', {
					'page.ts': "import { child } from './child.ts';\nexport const page = child;\n",
					'child.ts': 'export const child = 1;\n',
				});
				const entry = server.registerModule(at('page.ts'));
				await get(entry);
				fileSystem.write(at('page.ts'), 'export const page = ;\n');
				server.invalidateSource(at('page.ts'));
				await get(entry);
				fileSystem.write(at('child.ts'), 'export const child = 2;\n');
				expect(await (await get(server.registerModule(at('child.ts')))).text()).toContain('child = 2');
				server.announceChanges();

				server.invalidateSource(at('child.ts'));

				expect((await server.resolveUpdate(entry)).carriesUpdate).toBe(true);
				server.announceChanges();
				expect((await server.resolveUpdate(entry)).carriesUpdate).toBe(false);
			});

			it('serves the fix at a new version when nothing the module read says what fixed it', async () => {
				let failing = false;
				const { server, get, at } = await createGraph(
					'dev-transform-fixed-elsewhere',
					{ 'page.ts': "export const page = [GREETING, 'first'];\n" },
					{
						contributors: [
							inlineGreeting(() => {
								if (failing) throw new Error('not ready');
								return 'hello';
							}),
						],
					},
				);
				const entry = server.registerModule(at('page.ts'));
				await get(entry);
				failing = true;
				fileSystem.write(at('page.ts'), "export const page = [GREETING, 'second'];\n");
				server.invalidateSource(at('page.ts'));
				const { moduleUrl: broken } = await server.resolveUpdate(entry);
				expect(await (await get(broken!)).text()).toContain('first');

				failing = false;
				const fixed = await get(entry);

				expect(await fixed.text()).toContain('second');
				expect(server.getModuleUrl(entry)).not.toBe(broken);
				expect((await get(broken!)).status).toBe(409);
			});

			it('serves the last good code when a save imports a file that does not exist, and the save once it does', async () => {
				const watched: string[] = [];
				const { server, get, importOf, at, rootDir } = await createGraph(
					'dev-transform-missing-import',
					{ 'page.ts': 'export const page = 1;\n' },
					{ onInlinedInputs: (files) => watched.push(...files) },
				);
				const entry = server.registerModule(at('page.ts'));
				await get(entry);
				fileSystem.write(at('page.ts'), "import '../shared/late.ts';\nexport const page = 2;\n");
				server.invalidateSource(at('page.ts'));

				const broken = await get(entry);

				expect(broken.status).toBe(200);
				expect(await broken.text()).toContain('page = 1');
				expect(server.getFailureMessages()).toEqual([
					expect.stringContaining('Could not resolve "../shared/late.ts"'),
				]);
				const created = path.join(rootDir, 'shared/late.ts');
				expect(watched).toContain(created);

				fileSystem.write(created, 'export const late = 1;\n');
				server.invalidateSource(created);
				const fixed = await (await get(entry)).text();

				expect(fixed).toContain('page = 2');
				expect(importOf(fixed, 'late')).toContain('v=');
				expect(server.getFailureMessages()).toEqual([]);
			});

			it('leaves an import of a URL as written, without an error', async () => {
				const { server, get, at } = await createGraph('dev-transform-url-import', {
					'page.ts':
						"export const load = () => [import('https://example.test/a.js'), import('/public/b.js')];\n",
				});

				const code = await (await get(server.registerModule(at('page.ts')))).text();

				expect(code).toMatch(/import\(["']https:\/\/example\.test\/a\.js["']\)/u);
				expect(code).toMatch(/import\(["']\/public\/b\.js["']\)/u);
				expect(server.getFailureMessages()).toEqual([]);
			});

			it('serves code at a new version once a module that answered an error compiles with no input changed', async () => {
				let failing = true;
				let compiles = 0;
				const { server, get, at } = await createGraph(
					'dev-transform-first-compile-retry',
					{
						'page.ts': 'export const page = GREETING;\n',
						'other/page.ts': 'export const other = GREETING;\n',
					},
					{
						contributors: [
							inlineGreeting(() => {
								compiles += 1;
								if (failing) throw new Error('not ready');
								return 'hello';
							}),
						],
					},
				);
				const entry = server.registerModule(at('page.ts'));
				expect((await get(entry)).status).toBe(500);
				const failed = server.getModuleUrl(entry)!;

				failing = false;
				expect(await (await get(entry)).text()).toContain('"hello"');
				expect(server.getModuleUrl(entry)).not.toBe(failed);
				expect((await get(failed)).status).toBe(409);

				compiles = 0;
				await get(entry);
				expect(compiles).toBe(0);
				await get(server.registerModule(at('other/page.ts')));
				expect(compiles).toBe(1);
			});

			/**
			 * Stands in for the compile with a syntax check that serves the source as written.
			 *
			 * @remarks
			 * For a test of what the server does with the results of many saves, over sources that are already
			 * JavaScript: one real build for each save can outlast the test's time limit on a busy machine.
			 */
			function parseInsteadOfCompiling() {
				vi.spyOn(DevTransformBundler.prototype, 'compileModule').mockImplementation(async (file) => {
					const code = file.read()!;
					const [error] = parseSync(file.requestedPath, code).errors;
					if (error) throw new Error(error.message);
					return { code, inputs: [file.requestedPath], plugins: [] };
				});
			}

			it('is worth an update only when other code its closure serves changed, and all of it can load', async () => {
				parseInsteadOfCompiling();
				const { server, at } = await createGraph('dev-transform-carries-update', {
					'page.ts': "import { child } from './child.ts';\nexport const page = child;\n",
					'child.ts': 'export const child = 1;\n',
				});
				const entry = server.registerModule(at('page.ts'));
				const save = async (name: string, source: string) => {
					server.announceChanges();
					fileSystem.write(at(name), source);
					server.invalidateSource(at(name));
					return (await server.resolveUpdate(entry)).carriesUpdate;
				};
				await server.resolveUpdate(entry);

				expect(await save('page.ts', 'export const page = ;\n')).toBe(false);
				expect(await save('child.ts', 'export const child = 2;\n')).toBe(true);
				expect(await save('page.ts', 'export const page = = ;\n')).toBe(false);
				expect(await save('page.ts', "import './new.ts';\nexport const page = 2;\n")).toBe(false);
				expect(await save('new.ts', 'export const = ;\n')).toBe(false);
				expect(await save('new.ts', 'export const fixed = 1;\n')).toBe(true);
			});
		});

		describe('an import whose resolution changes', () => {
			async function createAliased() {
				const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-alias-fallback')));
				const at = (name: string) => path.join(rootDir, 'src', name);
				fileSystem.write(
					path.join(rootDir, 'tsconfig.json'),
					JSON.stringify({
						compilerOptions: { baseUrl: '.', paths: { '@theme/*': ['src/*.local', 'src/*.default'] } },
					}),
				);
				fileSystem.write(at('page.ts'), "import { theme } from '@theme/theme';\nexport const page = theme;\n");
				fileSystem.write(at('theme.default.ts'), "export const theme = 'default';\n");
				const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
				const server = new DevTransformServer({ appConfig: config });
				const get = async (url: string) =>
					(await server.tryHandleRequest(new Request(new URL(url, 'http://localhost'))))!;
				const themeUrl = async () => {
					const code = await (await get(server.registerModule(at('page.ts')))).text();
					return /["']([^"']*theme\.[a-z]+\.ts\?v=[^"']+)["']/.exec(code)?.[1] ?? code;
				};
				return { server, get, at, themeUrl, rootDir };
			}

			it('compiles an importer again when a file the alias tries first is created, and names the new file', async () => {
				const { server, get, at, themeUrl } = await createAliased();
				const before = await themeUrl();
				expect(before).toContain('theme.default.ts');

				fileSystem.write(at('theme.local.ts'), "export const theme = 'local';\n");
				server.invalidateSource(at('theme.local.ts'));

				const after = await themeUrl();
				expect(after).toContain('theme.local.ts');
				expect(await (await get(after)).text()).toContain('local');
			});

			it('names the file the alias falls back to when the one it tried first is deleted, and a later version when it is back', async () => {
				const { server, at, themeUrl } = await createAliased();
				fileSystem.write(at('theme.local.ts'), "export const theme = 'local';\n");
				server.invalidateSource(at('theme.local.ts'));
				const local = await themeUrl();
				const version = (url: string) => Number(/[?&]v=(\d+)/u.exec(url)![1]);

				fs.rmSync(at('theme.local.ts'));
				server.invalidateSource(at('theme.local.ts'));
				const fallback = await themeUrl();
				fileSystem.write(at('theme.local.ts'), "export const theme = 'local again';\n");
				server.invalidateSource(at('theme.local.ts'));
				const recreated = await themeUrl();

				expect(local).toContain('theme.local.ts');
				expect(fallback).toContain('theme.default.ts');
				expect(recreated).toContain('theme.local.ts');
				expect(version(recreated)).toBeGreaterThan(version(local));
			});

			it('reads the import of a stylesheet again when the stylesheet is deleted and when it is back', async () => {
				const { server, get, at } = await createAliased();
				const page = "import look from './look.css';\nexport const page = look;\n";
				fileSystem.write(at('look.css'), '.look { color: red; }\n');
				fileSystem.write(at('page.ts'), page);
				server.invalidateSource(at('page.ts'));
				const entry = server.registerModule(at('page.ts'));
				expect((await get(entry)).status).toBe(200);

				fs.rmSync(at('look.css'));
				server.invalidateSource(at('look.css'));
				const missing = await get(entry);
				expect(missing.status).toBe(500);
				expect(server.getFailureMessages()).toEqual([
					expect.stringContaining('Could not resolve "./look.css"'),
				]);

				fileSystem.write(at('look.css'), '.look { color: blue; }\n');
				server.invalidateSource(at('look.css'));
				expect(await (await get(entry)).text()).toMatch(/look\.css\?v=\d+/u);
				expect(server.getFailureMessages()).toEqual([]);
			});

			it.each([
				['stylesheet', 'shared.css', 'look.css', '.look { color: red; }\n'],
				['script', 'shared.ts', 'look.ts', "export default 'red';\n"],
			])(
				'reads the import of a linked %s again when only the link is deleted',
				async (_kind, shared, link, source) => {
					const { server, get, at } = await createAliased();
					fileSystem.write(at(shared), source);
					fs.symlinkSync(at(shared), at(link));
					fileSystem.write(at('page.ts'), `import look from './${link}';\nexport const page = look;\n`);
					server.invalidateSource(at('page.ts'));
					const entry = server.registerModule(at('page.ts'));
					expect((await get(entry)).status).toBe(200);

					fs.rmSync(at(link));
					server.invalidateSource(at(link));

					expect((await get(entry)).status).toBe(500);
					expect(server.getFailureMessages()).toEqual([
						expect.stringContaining(`Could not resolve "./${link}"`),
					]);
				},
			);

			it('names the stylesheet an alias falls back to when the one it tried first is deleted', async () => {
				const { server, get, at, rootDir } = await createAliased();
				fileSystem.write(
					path.join(rootDir, 'tsconfig.json'),
					JSON.stringify({
						compilerOptions: {
							baseUrl: '.',
							paths: { '@look': ['src/look.local.css', 'src/look.default.css'] },
						},
					}),
				);
				fileSystem.write(at('look.local.css'), '.look { color: red; }\n');
				fileSystem.write(at('look.default.css'), '.look { color: blue; }\n');
				fileSystem.write(at('page.ts'), "import look from '@look';\nexport const page = look;\n");
				const entry = server.registerModule(at('page.ts'));
				expect(await (await get(entry)).text()).toContain('look.local.css');

				fs.rmSync(at('look.local.css'));
				server.invalidateSource(at('look.local.css'));

				expect(await (await get(entry)).text()).toContain('look.default.css');
			});

			it.each([
				{ change: 'created', first: 'default', then: 'local' },
				{ change: 'deleted', first: 'local', then: 'default' },
			])(
				'names the file the alias finds now in the last good code of a broken importer when one is $change',
				async ({ change, first, then }) => {
					const { server, get, at, themeUrl } = await createAliased();
					const local = at('theme.local.ts');
					const apply = (exists: boolean) => {
						if (exists) fileSystem.write(local, "export const theme = 'local';\n");
						else fs.rmSync(local);
						server.invalidateSource(local);
					};
					if (change === 'deleted') apply(true);
					expect(await themeUrl()).toContain(`theme.${first}.ts`);
					fileSystem.write(at('page.ts'), 'export const page = ;\n');
					server.invalidateSource(at('page.ts'));
					await themeUrl();

					apply(change === 'created');
					const url = await themeUrl();

					expect(url).toMatch(new RegExp(`theme\\.${then}\\.ts\\?v=\\d+`, 'u'));
					expect(await (await get(url)).text()).toContain(`'${then}'`.replaceAll("'", '"'));
				},
			);
		});

		describe('a resolution that reads a barrel, or probes candidates of a Worker URL', () => {
			async function createApp(prefix: string, files: Record<string, string>, paths?: Record<string, string[]>) {
				const rootDir = path.fromNative(fs.realpathSync(createTempRoot(prefix)));
				const at = (name: string) => path.join(rootDir, 'src', name);
				if (paths) {
					fileSystem.write(
						path.join(rootDir, 'tsconfig.json'),
						JSON.stringify({ compilerOptions: { baseUrl: '.', paths } }),
					);
				}
				for (const [name, content] of Object.entries(files)) fileSystem.write(at(name), content);
				const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
				const server = new DevTransformServer({ appConfig: config });
				const pageCode = async () =>
					await (await server.tryHandleRequest(
						new Request(new URL(server.registerModule(at('page.ts')), 'http://localhost')),
					))!.text();
				return { server, at, pageCode };
			}

			it('gives an importer a new URL of the aliased barrel it imports when the barrel is edited to export another file', async () => {
				const { server, at, pageCode } = await createApp(
					'dev-transform-collapsed-barrel',
					{
						'page.ts': "import { value } from '@lib/barrel';\nexport const page = value;\n",
						'lib/barrel/index.ts': "export * from './a';\n",
						'lib/barrel/a.ts': "export const value = 'a';\n",
						'lib/barrel/b.ts': "export const value = 'b';\n",
					},
					{ '@lib/*': ['src/lib/*'] },
				);
				const barrelUrl = async () => /"([^"]*\/barrel\/index\.ts[^"]*)"/u.exec(await pageCode())?.[1];
				const barrelCode = async (url: string | undefined) =>
					await (await server.tryHandleRequest(new Request(new URL(url!, 'http://localhost'))))!.text();
				const before = await barrelUrl();
				expect(await barrelCode(before)).toContain('/barrel/a.ts?v=');

				fileSystem.write(at('lib/barrel/index.ts'), "export * from './b';\n");
				server.invalidateSource(at('lib/barrel/index.ts'));
				const after = await barrelUrl();

				expect(after).not.toBe(before);
				expect(await barrelCode(after)).toContain('/barrel/b.ts?v=');
			});

			it('compiles an importer again when a file that wins over the one its Worker URL resolved to is created', async () => {
				const { server, at, pageCode } = await createApp('dev-transform-worker-candidates', {
					'page.ts':
						"export const worker = new Worker(new URL('./w', import.meta.url), { type: 'module' });\n",
					'w.js': 'postMessage(1);\n',
				});
				const compile = vi.spyOn(DevTransformBundler.prototype, 'compileModule');
				await pageCode();
				const compiledBefore = compile.mock.calls.length;

				fileSystem.write(at('w.ts'), 'postMessage(2);\n');
				server.invalidateSource(at('w.ts'));
				await pageCode();

				expect(compiledBefore).toBeGreaterThan(0);
				expect(compile.mock.calls.length).toBeGreaterThan(compiledBefore);
			});
		});

		it('names the version of an update URL from the closure as it is crawled now', async () => {
			const { server, get, importOf, at } = await createGraph('dev-transform-update-url-crawl', {
				'page.ts': "import './b.ts';\n",
				'b.ts': 'export const b = 1;\n',
				'c.ts': 'export const c = 1;\n',
			});
			const entry = server.registerModule(at('page.ts'));
			await get(entry);
			fileSystem.write(at('b.ts'), "import './c.ts';\nexport const b = 2;\n");
			server.invalidateSource(at('b.ts'));
			fileSystem.write(at('c.ts'), 'export const c = 2;\n');
			server.invalidateSource(at('c.ts'));

			const { moduleUrl: update } = await server.resolveUpdate(server.registerModule(at('b.ts')));

			const imported = importOf(await (await get(entry)).text(), 'b');
			expect(update).toBe(imported.replace(/&g=.*$/u, ''));
		});

		it('answers no URL for an event path that is not a URL', async () => {
			const { server } = await createGraph('dev-transform-malformed-path', { 'm.ts': 'export const m = 1;\n' });

			expect(server.getModuleUrl('http://[')).toBeUndefined();
		});

		it('is one URL for a module of an import cycle, whichever of its modules imports it', async () => {
			const { server, get, importOf, at } = await createGraph('dev-transform-cycle', {
				'page.ts': "import { barrel } from './barrel.ts';\nexport const page = () => barrel;\n",
				'barrel.ts': "import { page } from './page.ts';\nexport const barrel = () => page;\n",
				'script.ts': "import './page.ts';\n",
			});
			const pageUrl = server.registerModule(at('page.ts'));
			const barrelUrl = server.registerModule(at('barrel.ts'));
			const scriptUrl = server.registerModule(at('script.ts'));

			for (const step of ['before', 'after']) {
				if (step === 'after') server.invalidateSource(at('barrel.ts'));
				const fromBarrel = importOf(await (await get(barrelUrl)).text(), 'page');
				const fromScript = importOf(await (await get(scriptUrl)).text(), 'page');
				expect(fromBarrel).toBe(fromScript);
				expect(await server.resolveImportUrl(at('page.ts'), at('page.ts'))).toBe(fromBarrel);
				expect(importOf(await (await get(pageUrl)).text(), 'barrel')).toContain('barrel.ts?v=');
			}
		});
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

		expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/leak.ts`)).toBeNull();
		expect((await get(`${DEV_TRANSFORM_URL_PREFIX}/inside.ts`))?.status).toBe(200);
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
		const get = () => server.tryHandleRequest(new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/tokens.ts`));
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

	it('never opens a file the deny list names that a served module imports, to compile, hash or version it', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-import')));
		const outside = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-import-outside')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		const secret = path.join(outside, '.env.local.ts');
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
		const leak = await server.tryHandleRequest(new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/leak.ts`));

		expect(response?.status).toBe(500);
		expect(await response!.text()).toContain('src/page.script.ts imports src/leak.ts, which leads to ');
		expect(leak?.status ?? 404).toBe(404);
		expect(opened).toEqual([]);
	});

	it('serves a module again once the denied link it imports is an ordinary file', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-recovers')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const { srcDir } = config.absolutePaths;
		const settings = path.join(srcDir, 'settings.json');
		fileSystem.write(path.join(srcDir, '.env.json'), '{"title":"secret"}');
		fs.symlinkSync('.env.json', settings);
		fileSystem.write(path.join(srcDir, 'page.script.ts'), "export { title } from './settings.json';\n");
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const server = new DevTransformServer({ appConfig: config });
		const get = (file: string) =>
			server.tryHandleRequest(new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/${file}`));
		expect((await get('page.script.ts'))?.status).toBe(500);

		fs.rmSync(settings);
		fileSystem.write(settings, '{"title":"public"}');
		server.invalidateSource(settings);

		expect((await get('page.script.ts'))?.status).toBe(200);
		expect((await get('settings.json'))?.status).toBe(200);
	});

	it('serves a module that declares its own require, or requires a package or an ordinary file', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-own-require')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const { srcDir } = config.absolutePaths;
		fileSystem.write(path.join(srcDir, '.env.json'), '{"title":"secret"}');
		fileSystem.write(path.join(srcDir, 'open.json'), '{"title":"public"}');
		fileSystem.write(
			path.join(srcDir, 'page.script.ts'),
			[
				"export const load = (require: (id: string) => unknown) => require('./.env.json');",
				"export const later = () => [require('some-package'), require('./open.json')];",
			].join('\n'),
		);
		const server = new DevTransformServer({ appConfig: config });

		const response = await server.tryHandleRequest(
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/page.script.ts`),
		);

		expect(response?.status).toBe(200);
	});

	it('never opens a barrel the deny list names that a tsconfig alias names, to resolve it or to discover its Components', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-denied-barrel')));
		const outside = path.join(rootDir, '.git');
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","private":true}');
		fileSystem.write(path.join(outside, 'lib/index.ts'), "export * from './real';\n");
		fileSystem.write(path.join(outside, 'lib/real.ts'), "export const Badge = 'outside';\n");
		fileSystem.write(
			path.join(rootDir, 'tsconfig.json'),
			JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@leak/*': ['.git/*'] } } }),
		);
		const kitaLike = () =>
			testIntegration({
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
		expect(await response?.text()).toContain('src/card.kita.tsx imports .git/lib/index.ts');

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

		expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/unused.ts`)).toBeNull();
		expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/@fs/${packageDir.replace(/^\//u, '')}/unused.ts`)).toBeNull();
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
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/tokens.ts`),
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

			expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/node_modules/acme/widget.ts`)).toBeNull();
			expect(await get(`${DEV_TRANSFORM_URL_PREFIX}/@fs/${packageFile.replace(/^\//u, '')}`)).toBeNull();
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

			expect((await get(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.ts`))?.status).toBe(200);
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

		it.each([
			{ name: 'a relative import', tsconfig: false, code: "import env from '../.env.json';" },
			{ name: 'a relative import, with a tsconfig', tsconfig: true, code: "import env from '../.env.json';" },
			{ name: 'a tsconfig alias', tsconfig: true, code: "import env from '@/.env.json';" },
			{ name: 'a package import', tsconfig: false, code: "import env from '#env';" },
			{ name: 'a require call', tsconfig: false, code: "const env = require('../.env.json');" },
			{
				name: 'a Worker URL, with a tsconfig',
				tsconfig: true,
				code: "const env = new Worker(new URL('../.env.ts', import.meta.url), { type: 'module' });",
			},
		])(
			'serves no file a denied link leads to, before or after a module with $name of it is requested',
			async ({ tsconfig, code }) => {
				const { get, config } = await rootSourceApp();
				const { rootDir } = config;
				const write = (file: string, content: string) => fileSystem.write(path.join(rootDir, file), content);
				const urlOf = (file: string) =>
					`${DEV_TRANSFORM_URL_PREFIX}/@fs/${path.join(rootDir, file).replace(/^\//u, '')}`;
				write('package.json', '{"name":"app","private":true,"imports":{"#env":"./.env.json"}}');
				if (tsconfig) write('tsconfig.json', '{"compilerOptions":{"paths":{"@/*":["./*"]}}}');
				write('node_modules/env/production.json', '{"token":"linked-secret"}');
				write('node_modules/env/production.ts', "export const token = 'linked-secret';\n");
				write('node_modules/env/public.json', '{"title":"public"}');
				fs.symlinkSync('node_modules/env/production.json', path.join(rootDir, '.env.json'));
				fs.symlinkSync('node_modules/env/production.ts', path.join(rootDir, '.env.ts'));
				fs.symlinkSync('node_modules/env/public.json', path.join(rootDir, 'public.json'));
				write('pages/leak.ts', `${code}\nexport { env };\n`);
				write('pages/open.ts', "export { default } from '../public.json';\n");
				const denied = [urlOf('node_modules/env/production.json'), urlOf('node_modules/env/production.ts')];

				for (const url of denied) expect(await get(url)).toBeNull();
				const page = await get(`${DEV_TRANSFORM_URL_PREFIX}/pages/leak.ts`);

				expect(page?.status).toBe(500);
				const text = await page!.text();
				expect(text).toMatch(/pages\/leak\.ts imports \.env\.(?:json|ts)\n/u);
				expect(text).not.toContain('linked-secret');
				expect((await get(`${DEV_TRANSFORM_URL_PREFIX}/pages/open.ts`))?.status).toBe(200);
				for (const url of denied) expect(await get(url)).toBeNull();
				expect((await get(urlOf('node_modules/env/public.json')))?.status).toBe(200);
			},
		);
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
			return { server: new DevTransformServer({ appConfig: config }), island, uiDir };
		}

		it('serves the modules the server registers from it and what they import, and no other file, with no workspace marker', async () => {
			const { server, uiDir } = await linkedPackageApp({ workspaceMarker: false });
			const hydrateSupport = path.join(uiDir, 'hydrate-support.ts');
			fileSystem.write(hydrateSupport, 'export const hydrated = true;\n');
			const shell = path.join(uiDir, 'shell.ts');
			fileSystem.write(shell, "import { label } from './label.ts';\nexport const shell = label;\n");
			fileSystem.write(path.join(uiDir, 'label.ts'), "export const label = 'shell';\n");
			fileSystem.write(path.join(uiDir, 'private.ts'), "export const secret = 'ui';\n");
			const get = (url: string) => server.tryHandleRequest(new Request(`http://localhost${url}`));

			expect((await get(server.registerModule(hydrateSupport)))?.status).toBe(200);
			const shellResponse = await get(server.registerModule(shell));
			expect(shellResponse?.status).toBe(200);
			const labelUrl = /["']([^"']+label\.ts[^"']*)["']/u.exec(await shellResponse!.text())?.[1];
			expect(await (await get(labelUrl!))!.text()).toContain('const label = "shell"');
			expect(
				await get(`${DEV_TRANSFORM_URL_PREFIX}/@fs/${path.join(uiDir, 'private.ts').replace(/^\//u, '')}`),
			).toBeNull();
		});

		it('serves it as the app is served when a module names its file by path', async () => {
			const { server, island, uiDir } = await linkedPackageApp({ workspaceMarker: false });
			const entry = path.join(uiDir, 'entry.ts');
			fileSystem.write(entry, `import { island } from '${island}';\nexport const entry = island;\n`);

			const response = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(entry)}`),
			);

			const code = await response!.text();
			expect(code).toContain(`${DEV_TRANSFORM_URL_PREFIX}/@fs/`);
			expect(code).not.toContain('/assets/vendors/');
		});

		it('registers and serves its module when a workspace marker above both holds it', async () => {
			const { server, island } = await linkedPackageApp({ workspaceMarker: true });

			const response = await server.tryHandleRequest(
				new Request(`http://localhost${server.registerModule(island)}`),
			);

			expect(response?.status).toBe(200);
		});
	});

	it('gives one instance of an installed package to an import of its name and to one of its file', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-package-by-path')));
		fileSystem.write(path.join(rootDir, 'package.json'), '{"name":"app","type":"module"}');
		const kit = path.join(rootDir, 'node_modules/@acme/kit');
		fileSystem.write(
			path.join(kit, 'package.json'),
			JSON.stringify({ name: '@acme/kit', version: '1.0.0', type: 'module', exports: './index.js' }),
		);
		fileSystem.write(path.join(kit, 'index.js'), "export { context } from './context.js';\n");
		fileSystem.write(path.join(kit, 'context.js'), "export const context = { marker: 'one-context' };\n");
		const script = path.join(rootDir, 'src/app.script.ts');
		fileSystem.write(
			script,
			[
				"import { context as byName } from '@acme/kit';",
				`import { context as byFile } from '${path.join(kit, 'index.js')}';`,
				`import { context as inner } from '${path.join(kit, 'context.js')}';`,
				'export const contexts = [byName, byFile, inner];',
			].join('\n'),
		);
		const server = new DevTransformServer({
			appConfig: await finalizeEcoPagesConfig({ rootDir, integrations: [] }),
		});
		const read = async (url: string) =>
			(await server.tryHandleRequest(new Request(`http://localhost${url}`)))!.text();

		const code = await read(server.registerModule(script));

		const [byName, byFile, inner] = [...code.matchAll(/from\s*["']([^"']+)["']/gu)].map((match) => match[1]!);
		expect(byName).toMatch(/^\/assets\/vendors\/acme-kit\./);
		expect(byFile).toBe(byName);
		expect(inner).toMatch(/^\/assets\/vendors\/acme-kit-context\.js\./);
		const definition = 'one-context';
		expect((await read(inner!)).includes(definition)).toBe(true);
		expect((await read(byName!)).includes(definition)).toBe(false);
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
			const fsUrl = (file: string) => `${DEV_TRANSFORM_URL_PREFIX}/@fs/${file.replace(/^\//, '')}`;
			return { rootDir, packageDir, view, outside, config, server, get, fsUrl };
		}

		it('serves a registered view of a package the process compiled, and the modules it imports', async () => {
			const { server, view, get } = await installedPackageApp();

			const response = await get(server.registerModule(view));
			expect(response?.status).toBe(200);
			const labelUrl = /["']([^"']+label\.ts[^"']*)["']/.exec(await response!.text())?.[1];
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

		it('serves a module the server registers from a package the process never compiled, such as an Integration runtime entry', async () => {
			const { server, rootDir, get } = await installedPackageApp();
			const other = path.join(rootDir, 'node_modules/other/index.ts');
			fileSystem.write(
				path.join(rootDir, 'node_modules/other/package.json'),
				'{"name":"other","version":"1.0.0"}',
			);
			fileSystem.write(other, 'export const other = 1;\n');

			expect((await get(server.registerModule(other)))?.status).toBe(200);
		});

		it('serves no file of a package a module request names, when no registered module reached it', async () => {
			const { rootDir, get, fsUrl } = await installedPackageApp();
			const other = path.join(rootDir, 'node_modules/other/index.ts');
			fileSystem.write(other, 'export const other = 1;\n');

			expect(await get(fsUrl(other))).toBeNull();
		});
	});

	it('registerModule returns a stable dev-transform URL', async () => {
		const rootDir = createTempRoot('dev-transform-server-register');
		const config = await finalizeEcoPagesConfig({ rootDir });
		const server = new DevTransformServer({ appConfig: config });
		const sourcePath = path.join(config.absolutePaths.srcDir, 'pages', 'index.tsx');

		const firstUrl = server.registerModule(sourcePath);
		const secondUrl = server.registerModule(sourcePath);

		expect(firstUrl).toBe(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.tsx`);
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
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/missing.ts`),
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
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/pages/index.tsx`),
		);

		expect(response?.status).toBe(200);
		expect(response?.headers.get('Content-Type')).toContain('javascript');
		expect(await response!.text()).toContain('home');
		expect(server.getRegisteredSourcePath(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.tsx`)).toBe(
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
		expect(entryCode).toMatch(new RegExp(`${DEV_TRANSFORM_URL_PREFIX}/pages/lazy-part\\.ts\\?v=[0-9a-f]+`));

		const chunkResponse = await server.tryHandleRequest(
			new Request(`http://localhost${DEV_TRANSFORM_URL_PREFIX}/pages/lazy-part.ts`),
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
		const readVendor = async (url = vendorUrl) =>
			(await server.tryHandleRequest(new Request(`http://localhost${url}`)))?.text();
		expect(await readVendor()).toContain('release-one');

		writeFixturePackage(rootDir, 'fixture-lib', "export const release = 'release-two';\n");
		expect(await readVendor()).toContain('release-one');

		fs.writeFileSync(lockfile, 'lockfileVersion: two, reinstalled\n');
		const later = new Date(Date.now() + 60_000);
		fs.utimesSync(lockfile, later, later);
		vi.spyOn(Date, 'now').mockReturnValue(later.getTime());
		expect(await readVendor()).toContain('earlier vendor graph');
		const rewritten = await requestConsumer(
			server,
			path.join(config.absolutePaths.srcDir, 'vendor-consumer.ts'),
			"import { release } from 'fixture-lib';\nexport { release };\n",
		);
		expect(await readVendor(rewritten.match(/['"](\/assets\/vendors\/[^'"]+)['"]/u)?.[1])).toContain('release-two');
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
			const kitaLike = () =>
				testIntegration({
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

			const refreshed = await server.resolveImportUrl('fixture-lib', path.join(rootDir, 'package.json'));
			const served = await server.tryHandleRequest(new Request(`http://localhost${refreshed}`));
			expect(await served?.text()).toContain('transformed-after-setup');
		});

		it('gives the vendor bundle plugins the access policy it gives module plugins', async () => {
			const rootDir = createWarmupApp('dev-transform-vendor-plugin-access', ['fixture-lib']);
			fs.writeFileSync(path.join(rootDir, '.env'), 'SECRET=1\n');
			const component = writeSource(rootDir, 'src/component.ts', 'export const value = 1;\n');
			const received: DevTransformFileAccess[] = [];
			const contributor: DevTransformBundleContributor = {
				getVendorEntries: () => ({ resolveFrom: rootDir, specifiers: ['fixture-lib'] }),
				getVendorBundlePlugins: async (access) => {
					received.push(access);
					return [];
				},
			};
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const server = new DevTransformServer({ appConfig: config, contributors: [contributor] });

			await server.warmupBrowserGraph({ entryFiles: [] });
			await server.resolveImportUrl('fixture-lib', path.join(rootDir, 'package.json'));

			const access = received.at(-1);
			assert.ok(access);
			expect(access.authorize(path.join(rootDir, '.env'))).toBeUndefined();
			expect(access.authorize(component)?.read()).toBe('export const value = 1;\n');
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
				expect(await serve()).toContain(`Could not resolve "${specifier}"`);

				const child = writeSource(rootDir, 'src/child.ts', 'export const child = 1;\n');
				server.invalidateSource(child);

				expect(await serve()).toContain(`${DEV_TRANSFORM_URL_PREFIX}/child.ts`);
			},
		);

		describe('a package that leads to a denied file', () => {
			const SECRET = 'package-secret';

			/** Serves a script that runs `code` and returns the text of it and of each package file it links. */
			async function serveScript(code: string) {
				const rootDir = path.fromNative(fs.realpathSync(createApp('dev-transform-vendor-denied', ['other'])));
				const inPackage = (file: string) => path.join(rootDir, 'node_modules/acme', file);
				const json = JSON.stringify({ token: SECRET });
				const exported = {
					'./env': './.env.json',
					'./link': './link.json',
					'./inner': './inner.js',
					'./inner-link': './inner-link.js',
					'./inner-package': './inner-package.js',
					'./extensionless': './extensionless.js',
					'./file-url': './file-url.js',
					'./require': './require.cjs',
					'./condition': { require: './.env.json', import: './public.json' },
					'./browser-map': './browser-map.js',
					'./public': './public.json',
				};
				fileSystem.write(
					inPackage('package.json'),
					JSON.stringify({
						name: 'acme',
						type: 'module',
						exports: exported,
						browser: { './settings.json': './.env.json' },
					}),
				);
				fileSystem.write(inPackage('.env.json'), json);
				fileSystem.write(inPackage('env/production.json'), json);
				fs.symlinkSync('env/production.json', inPackage('.env.linked.json'));
				fs.symlinkSync('.env.linked.json', inPackage('link.json'));
				fileSystem.write(inPackage('public.json'), '{"title":"public-title"}');
				for (const [file, source] of [
					['inner.js', './.env.json'],
					['inner-link.js', './link.json'],
					['inner-package.js', 'other/.env.json'],
					['extensionless.js', './.env'],
					['file-url.js', `file://${inPackage('.env.json')}`],
					['browser-map.js', './settings.json'],
				] as const) {
					fileSystem.write(inPackage(file), `import value from '${source}';\nexport default value;\n`);
				}
				fileSystem.write(inPackage('settings.json'), '{}');
				fileSystem.write(inPackage('require.cjs'), "module.exports = require('acme/condition');\n");
				const other = path.join(rootDir, 'node_modules/other');
				fileSystem.write(path.join(other, 'package.json'), '{"name":"other","type":"module"}');
				fileSystem.write(path.join(other, '.env.json'), json);
				const script = writeSource(rootDir, 'src/app.script.ts', code);
				const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
				const server = new DevTransformServer({ appConfig: config });
				vi.spyOn(console, 'error').mockImplementation(() => {});
				const get = async (url: string) =>
					(await server.tryHandleRequest(new Request(new URL(url, 'http://localhost'))))!;
				const page = await get(server.registerModule(script));
				const text = await page.text();
				const files = new Map<string, string>();
				const collect = async (code: string, base: string): Promise<void> => {
					for (const [, link] of code.matchAll(/["']([^"'\s]*\.js(?:\?[^"'\s]*)?)["']/gu)) {
						const { href, pathname } = new URL(link!, base);
						if (!pathname.startsWith('/assets/vendors/') || files.has(href)) continue;
						files.set(href, await (await get(href)).text());
						await collect(files.get(href)!, href);
					}
				};
				await collect(text, 'http://localhost');
				return { rootDir, status: page.status, text, files: [...files.values()] };
			}

			it.each([
				['env', 'a page loads acme/.env.json'],
				['link', 'a page loads acme/link.json, which leads to acme/.env.linked.json'],
				['inner', 'acme/inner.js imports acme/.env.json'],
				['inner-link', 'acme/inner-link.js imports acme/link.json, which leads to acme/.env.linked.json'],
				['inner-package', 'acme/inner-package.js imports other/.env.json'],
				['extensionless', 'acme/extensionless.js imports acme/.env.json'],
				['file-url', 'acme/file-url.js imports acme/.env.json'],
				['require', 'acme/require.cjs imports acme/.env.json'],
				['browser-map', 'acme/browser-map.js imports acme/.env.json'],
			])('refuses acme/%s and names the import by its path in the app', async (entry, use) => {
				const { rootDir, status, text, files } = await serveScript(
					`import value from 'acme/${entry}';\nexport { value };\n`,
				);

				expect([text, ...files].join('\n')).not.toContain(SECRET);
				expect(status).toBe(500);
				expect(text).toContain(`\n  ${use.replaceAll(/(?:acme|other)\//gu, 'node_modules/$&')}\n`);
				expect(text).not.toContain(rootDir);
				expect(text).not.toContain('file://');
			});

			it('names no path of the machine when a package cannot be resolved', async () => {
				const { rootDir, status, text } = await serveScript("import 'missing-package';\n");

				expect(status).toBe(500);
				expect(text).toContain('Unable to resolve bare import "missing-package" from src ');
				expect(text).not.toContain(rootDir);
			});

			it('serves another JSON file of the package', async () => {
				const { status, files } = await serveScript("import value from 'acme/public';\nexport { value };\n");

				expect(status).toBe(200);
				expect(files.join('\n')).toContain('public-title');
			});
		});

		it('keeps the build error of a vendor entry through the refusal of a request of an earlier graph', async () => {
			const rootDir = createApp('dev-transform-vendor-error-kept', ['good-lib', 'bad-lib']);
			fs.writeFileSync(
				path.join(rootDir, 'node_modules', 'bad-lib', 'index.js'),
				"export { missing } from './missing.js';\n",
			);
			const script = writeSource(rootDir, 'src/app.script.ts', "export { marker } from 'good-lib';\n");
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const errors: string[] = [];
			const server = new DevTransformServer({ appConfig: config, onTransformError: (m) => errors.push(m) });
			vi.spyOn(console, 'error').mockImplementation(() => {});
			await server.tryHandleRequest(new Request(`http://localhost${server.registerModule(script)}`));
			await server.resolveImportUrl('bad-lib', script).catch(() => undefined);
			const entry = resolveBarePackageBrowserEntry(rootDir, 'bad-lib');
			assert.ok(entry);
			const badUrl = `/assets/vendors/bad-lib.${contentHash(entry.path, 8)}.js`;
			const request = (query: string) =>
				server.tryHandleRequest(new Request(`http://localhost${badUrl}${query}`));

			expect((await request(''))?.status).toBe(500);
			expect(server.getFailureMessages()).toHaveLength(1);

			const reported = [...errors];
			expect((await request('?g=earlier.0'))?.status).toBe(409);
			expect(server.getFailureMessages()).toHaveLength(1);
			expect(errors).toEqual(reported);
		});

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
