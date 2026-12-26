import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { tmpdir } from 'node:os';
import { afterEach, describe, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../../../config/assembly/finalize-config.ts';
import {
	getServerBundleOutputPaths,
	resolveProductionServerEntry,
} from '../../../build/server-bundle-deploy-manifest.ts';
import { loadServeConfig } from '../../../config/load-serve-config.ts';
import { SERVE_CONFIG_FILENAME, type ServeConfig } from '../../../deployment/serve-config.ts';
import { ProductionBundle } from '../../../deployment/production-bundle.ts';
import { SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';
import { ServerStaticBuilder } from './server-static-builder.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import type { StaticSiteGenerator } from '../../../static-site-generator/static-site-generator.ts';

const writeGeneratedFiles = async (): Promise<void> => {};

/**
 * Imports `filePath` through its real path.
 *
 * @remarks
 * Node gives a module the `import.meta` of its real path, while the Vitest
 * module runner keeps a symlinked one (macOS temp folders), which would hide a
 * path computed against the wrong one.
 */
async function importByRealPath<T>(filePath: string): Promise<T> {
	return (await import(path.toFileUrl(path.fromNative(realpathSync(filePath))).href)) as T;
}

/** Links this core into `rootDir`'s `node_modules`, so the `./serve` entries `eco.serve.mjs` imports resolve there. */
function linkCore(rootDir: string): void {
	const linked = path.join(rootDir, 'node_modules/@ecopages/core');
	mkdirSync(path.dirname(linked), { recursive: true });
	symlinkSync(path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../..'), linked, 'dir');
}

/**
 * @remarks
 * Each build here runs in process and imports its output in process, so it opts out of the standalone build: a copy of
 * core in the output's `node_modules` would be a second core beside this process's.
 */
describe('build → start contract', () => {
	const tempDirs: string[] = [];
	const originalCwd = path.cwd();

	afterEach(() => {
		process.chdir(originalCwd);
		for (const tempDir of tempDirs.splice(0)) {
			fileSystem.remove(tempDir);
		}
	});

	it('emits a runnable server bundle and manifest when the app registers a server route', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-build-start-contract-')));
		tempDirs.push(rootDir);
		process.chdir(rootDir);

		writeFileSync(path.join(rootDir, 'app.ts'), 'export const ready = true;\n', 'utf8');
		writeFileSync(
			path.join(rootDir, 'eco.config.ts'),
			`export default { rootDir: ${JSON.stringify(rootDir)} };\n`,
			'utf8',
		);

		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false }, distDir: 'dist', workDir: '.eco' },
			{ globalScriptResolution: 'browser-build' },
		);

		const staticSiteGenerator = {
			run: async () => {},
			writeDefaults() {},
		} as unknown as StaticSiteGenerator;

		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			serverRoutes: ['GET /api/health'],
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
			writeGeneratedFiles,
		});

		const { serverEntryPath, manifestPath } = getServerBundleOutputPaths(appConfig);

		assert.equal(fileSystem.exists(serverEntryPath), true, 'expected dist/server/app.mjs');
		assert.equal(fileSystem.exists(manifestPath), true, 'expected dist/server/manifest.json');

		const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, string>;
		assert.equal(manifest.serverEntry, SERVER_BUNDLE_FILENAME);
		assert.deepEqual(
			Object.entries(manifest).filter(([, value]) => path.isAbsolute(value)),
			[],
			'the deploy manifest holds no absolute path',
		);

		const resolvedEntry = resolveProductionServerEntry(rootDir, 'dist');
		assert.equal(resolvedEntry, serverEntryPath);
	});

	it('emits the views the server entry imports before loading a Page and keeps the Page module beside its serverFiles', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = fileSystem.realpath(fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-decision-')));
		tempDirs.push(rootDir);
		const pagePath = path.join(rootDir, 'src/pages/index.ts');
		const viewPath = path.join(rootDir, 'src/pages/latest.html');
		fileSystem.write(
			path.join(rootDir, 'app.ts'),
			'export const loadView = () => import("./src/pages/latest.html");',
		);
		fileSystem.write(viewPath, '<h1>Latest</h1>');
		fileSystem.write(path.join(rootDir, 'src/data/policy.txt'), 'revalidate');
		fileSystem.write(
			pagePath,
			`import { readFileSync } from 'node:fs';
			const policy = readFileSync(new URL('./policy.txt', import.meta.url), 'utf8');
			export const moduleDir = import.meta.dirname;
			export default Object.assign(() => '', { cache: policy === 'revalidate' ? () => ({ revalidate: 60 }) : 'static' });`,
		);
		const corePackageDir = path.join(rootDir, 'node_modules/@ecopages/core');
		fileSystem.write(
			path.join(corePackageDir, 'package.json'),
			JSON.stringify({
				name: '@ecopages/core',
				type: 'module',
				exports: { './view-reference': './view-reference.js', './html-pages/serve': './html-pages-serve.js' },
			}),
		);
		fileSystem.write(
			path.join(corePackageDir, 'view-reference.js'),
			'export const createViewReference = (filePath) => ({ filePath });',
		);
		fileSystem.write(
			path.join(corePackageDir, 'html-pages-serve.js'),
			"export const createServeIntegration = () => ({ name: 'html-pages' });",
		);
		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false }, serverFiles: ['src/data/policy.txt'] },
			{ globalScriptResolution: 'browser-build' },
		);
		const { serverOutdir, manifestPath } = getServerBundleOutputPaths(appConfig);
		const runtime = requireAppRuntime(appConfig);
		const loadPage = () => runtime.moduleLoader.importModule<{ default: unknown; moduleDir: string }>(pagePath);
		const loadedPages: Array<NonNullable<Awaited<ReturnType<typeof loadPage>>>> = [];
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime,
			staticSiteGenerator: { run: async () => {}, writeDefaults() {} } as unknown as StaticSiteGenerator,
			serveOptions: {},
			entryFile: 'app.ts',
		});

		await builder.build(undefined, {
			router: {
				templateRoutes: [{ kind: 'exact', role: 'page', pathname: '/', filePath: pagePath }],
			} as unknown as RouteRegistry,
			routeRendererFactory: {
				getPageRenderer: () => ({
					loadPageModule: async () => {
						assert.ok(await runtime.moduleLoader.importModule(viewPath));
						assert.equal(fileSystem.exists(manifestPath), false);
						const loadedPage = await loadPage();
						assert.ok(loadedPage);
						loadedPages.push(loadedPage);
						return loadedPage;
					},
				}),
			} as unknown as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
			writeGeneratedFiles,
		});

		const publishedPage = await loadPage();
		assert.ok(publishedPage);
		assert.equal(path.resolve(publishedPage.moduleDir), path.resolve(serverOutdir));
		assert.equal(loadedPages.length, 1);
		assert.equal(publishedPage, loadedPages[0]);
		assert.equal(fileSystem.readFileSync(path.join(serverOutdir, 'policy.txt')), 'revalidate');
		assert.equal(resolveProductionServerEntry(rootDir, 'dist'), path.join(serverOutdir, SERVER_BUNDLE_FILENAME));
	});

	it('turns an HTML view a handler module of the server entry imports into a View Reference', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = fileSystem.realpath(fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-html-view-')));
		tempDirs.push(rootDir);
		fileSystem.write(path.join(rootDir, 'app.ts'), 'export const loadView = () => import("./src/handler.ts");');
		fileSystem.write(path.join(rootDir, 'src/handler.ts'), 'export { default } from "./pages/latest.html";');
		fileSystem.write(path.join(rootDir, 'src/pages/latest.html'), '<h1>Latest</h1>');
		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false } },
			{ globalScriptResolution: 'browser-build' },
		);
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator: { run: async () => {}, writeDefaults() {} } as unknown as StaticSiteGenerator,
			serveOptions: {},
			entryFile: 'app.ts',
			serverRoutes: ['GET /api/health'],
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as unknown as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
			writeGeneratedFiles,
		});

		const { serverOutdir } = getServerBundleOutputPaths(appConfig);
		const manifest = JSON.parse(
			fileSystem.readFileSync(path.join(serverOutdir, 'server-modules.json')).toString(),
		) as {
			views?: string[];
		};
		assert.deepEqual(manifest.views, ['src/pages/latest.html']);
	});

	it('records the app root relative to the graph, so the serve config lays the app out from the bundle', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-build-start-default-root-')));
		tempDirs.push(rootDir);
		process.chdir(rootDir);

		writeFileSync(path.join(rootDir, 'app.ts'), 'export const ready = true;\n', 'utf8');
		const configPath = path.join(rootDir, 'eco.config.ts');
		writeFileSync(configPath, 'export default {};\n', 'utf8');

		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false }, distDir: 'dist', workDir: '.eco' },
			{ configFilePath: configPath, globalScriptResolution: 'browser-build' },
		);

		const staticSiteGenerator = { run: async () => {}, writeDefaults() {} } as unknown as StaticSiteGenerator;
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			serverRoutes: ['GET /api/health'],
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
			writeGeneratedFiles,
		});

		const { serverOutdir } = getServerBundleOutputPaths(appConfig);
		linkCore(rootDir);
		const loadedConfig = await loadServeConfig({ dir: serverOutdir, cwd: rootDir });
		assert.equal(loadedConfig.rootDir, rootDir);
		assert.equal(loadedConfig.absolutePaths.distDir, path.join(rootDir, 'dist/client'));
	});

	it('writes the server bundle into the configured distDir and finds it there', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-build-start-dist-dir-')));
		tempDirs.push(rootDir);
		process.chdir(rootDir);

		writeFileSync(path.join(rootDir, 'app.ts'), 'export const ready = true;\n', 'utf8');
		const configPath = path.join(rootDir, 'eco.config.ts');
		writeFileSync(configPath, 'export default {};\n', 'utf8');

		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false }, distDir: 'build', workDir: '.eco' },
			{ configFilePath: configPath, globalScriptResolution: 'browser-build' },
		);
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator: { run: async () => {}, writeDefaults() {} } as unknown as StaticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			serverRoutes: ['GET /api/health'],
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
			writeGeneratedFiles,
		});

		const { serverEntryPath, serverOutdir } = getServerBundleOutputPaths(appConfig);
		assert.equal(serverOutdir, path.join(rootDir, 'build', 'server'));
		assert.equal(resolveProductionServerEntry(rootDir, 'build'), serverEntryPath);
		assert.equal(resolveProductionServerEntry(rootDir, 'dist'), undefined);
		assert.equal(
			new ProductionBundle('build', rootDir).serveConfig(),
			path.join(serverOutdir, SERVE_CONFIG_FILENAME),
		);
	});

	it('does not emit a server bundle for static-only apps', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-build-start-contract-')));
		tempDirs.push(rootDir);
		process.chdir(rootDir);

		writeFileSync(path.join(rootDir, 'app.ts'), 'export const ready = true;\n', 'utf8');

		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false }, distDir: 'dist', workDir: '.eco' },
			{ globalScriptResolution: 'browser-build' },
		);
		fileSystem.ensureDir(appConfig.absolutePaths.publicDir);
		writeFileSync(path.join(appConfig.absolutePaths.publicDir, 'public.txt'), 'public');

		const staticSiteGenerator = {
			writeDefaults() {},
			run: async () => {
				writeFileSync(path.join(appConfig.absolutePaths.distDir, 'index.html'), '<html></html>');
			},
		} as unknown as StaticSiteGenerator;

		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
			writeGeneratedFiles,
		});

		const { serverEntryPath, manifestPath } = getServerBundleOutputPaths(appConfig);

		assert.equal(fileSystem.exists(serverEntryPath), false, 'should not produce dist/server/app.mjs');
		assert.equal(fileSystem.exists(manifestPath), false, 'should not produce dist/server/manifest.json');
		assert.equal(fileSystem.exists(path.join(rootDir, 'dist', 'client', 'index.html')), true);
		assert.equal(fileSystem.exists(path.join(rootDir, 'dist', 'client', 'public.txt')), true);
		assert.equal(fileSystem.exists(path.join(rootDir, 'dist', 'index.html')), false);
		assert.equal(fileSystem.exists(path.join(rootDir, 'dist', 'client', 'server')), false);

		const resolvedEntry = resolveProductionServerEntry(rootDir, 'dist');
		assert.equal(resolvedEntry, undefined);
	});

	it.each([
		{ deploy: 'a static-only build', serverRoutes: [], preview: false, warns: false },
		{
			deploy: 'a server that is not standalone',
			serverRoutes: ['GET /api/health'],
			preview: false,
			warns: true,
		},
		{
			deploy: 'a server ecopages preview serves from the build process',
			serverRoutes: ['GET /api/health'],
			preview: true,
			warns: false,
		},
	])(
		'logs the warning the graph recorded about packages outside the app folder for $deploy: $warns',
		async ({ serverRoutes, preview, warns }) => {
			vi.stubEnv('NODE_ENV', 'production');
			const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-build-start-contract-')));
			tempDirs.push(rootDir);
			process.chdir(rootDir);
			writeFileSync(path.join(rootDir, 'app.ts'), 'export const ready = true;\n', 'utf8');
			const appConfig = await finalizeEcoPagesConfig(
				{ rootDir, build: { standalone: false }, distDir: 'dist', workDir: '.eco' },
				{ globalScriptResolution: 'browser-build' },
			);
			const warning = 'dist/server/app.mjs imports 1 package from outside the app folder (oxc-parser)';
			const staticSiteGenerator = {
				writeDefaults() {},
				run: async () => {
					requireAppRuntime(appConfig).serverGraphPackagesOutsideRoot.set('dist/server/app.mjs', warning);
				},
			} as unknown as StaticSiteGenerator;
			const logger = { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() };

			await new ServerStaticBuilder({
				appConfig,
				runtime: requireAppRuntime(appConfig),
				staticSiteGenerator,
				serveOptions: { hostname: '127.0.0.1', port: 3000 },
				entryFile: 'app.ts',
				serverRoutes,
				logger,
			}).build(
				{ preview },
				{
					router: { templateRoutes: [] } as unknown as RouteRegistry,
					routeRendererFactory: {} as StaticGenerationRendererResolver,
					importServerModule: async () => ({}),
					writeGeneratedFiles,
				},
			);

			assert.deepEqual(logger.warn.mock.calls, warns ? [[warning]] : []);
		},
	);

	it('emits eco.serve.mjs and no eco.config.mjs, and starts from dist alone with the config and the entry removed', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		vi.stubEnv('ECOPAGES_BASE_URL', undefined);
		const rootDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-dist-only-'))));
		tempDirs.push(rootDir);
		process.chdir(rootDir);

		const entryPath = path.join(rootDir, 'app.ts');
		const configPath = path.join(rootDir, 'eco.config.ts');
		writeFileSync(entryPath, 'export const ready = true;\n', 'utf8');
		writeFileSync(configPath, "throw new Error('a start imported the config');\n", 'utf8');

		const appConfig = await finalizeEcoPagesConfig(
			{
				rootDir,
				baseUrl: 'http://dist-only.com',
				maxWebSocketMessageSize: 4096,
				build: { standalone: false },
				distDir: 'dist',
				workDir: '.eco',
				robotsTxt: { preferences: { '*': ['/private'] } },
			},
			{ configFilePath: configPath, globalScriptResolution: 'browser-build' },
		);
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator: { run: async () => {}, writeDefaults() {} } as unknown as StaticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			serverRoutes: ['GET /api/health'],
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
			writeGeneratedFiles,
		});

		const { serverOutdir, manifestPath } = getServerBundleOutputPaths(appConfig);
		assert.equal(fileSystem.exists(path.join(serverOutdir, 'eco.config.mjs')), false);
		const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { serveConfig?: string };
		assert.equal(manifest.serveConfig, SERVE_CONFIG_FILENAME);

		linkCore(rootDir);
		const projection = await importByRealPath<{ default: () => ServeConfig }>(
			path.join(serverOutdir, SERVE_CONFIG_FILENAME),
		);
		const { data } = projection.default();
		assert.equal(data.rootFromGraph, '../..');
		assert.equal(data.baseUrl, 'http://dist-only.com');
		assert.equal('robotsTxt' in data, false, 'build-only fields stay out of the serve config');

		rmSync(configPath);
		rmSync(entryPath);
		const loaded = await loadServeConfig({ dir: serverOutdir, cwd: rootDir });
		assert.equal(loaded.rootDir, rootDir);
		assert.equal(loaded.baseUrl, 'http://dist-only.com');
		assert.equal(loaded.maxWebSocketMessageSize, 4096);
		assert.deepEqual(
			loaded.integrations.map(({ name, serve }) => [name, serve.module]),
			[['html-pages', '@ecopages/core/html-pages/serve']],
		);
		assert.equal(loaded.processors.size, 0);
	});
});
