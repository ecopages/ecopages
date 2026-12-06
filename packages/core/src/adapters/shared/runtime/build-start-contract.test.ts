import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { tmpdir } from 'node:os';
import { afterEach, describe, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../../../config/assembly/finalize-config.ts';
import {
	assertProductionConfigIdentity,
	getServerBundleOutputPaths,
	resolveProductionServerEntry,
} from '../../../build/server-bundle-deploy-manifest.ts';
import { EMITTED_ECO_CONFIG_FILENAME, resolveEcoConfigPath } from '../../../config/resolve-eco-config-path.ts';
import { loadEcoPagesConfig } from '../../../config/load-eco-config.ts';
import { SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';
import { ServerStaticBuilder } from './server-static-builder.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import type { StaticSiteGenerator } from '../../../static-site-generator/static-site-generator.ts';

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

	it('emits a runnable server bundle and manifest when needsServerBundle is true', async () => {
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
		} as unknown as StaticSiteGenerator;

		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			needsServerBundle: true,
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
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
				exports: { './view-reference': './view-reference.js' },
			}),
		);
		fileSystem.write(
			path.join(corePackageDir, 'view-reference.js'),
			'export const createViewReference = (filePath) => ({ filePath });',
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
			staticSiteGenerator: { run: async () => {} } as unknown as StaticSiteGenerator,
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
			staticSiteGenerator: { run: async () => {} } as unknown as StaticSiteGenerator,
			serveOptions: {},
			entryFile: 'app.ts',
			needsServerBundle: true,
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as unknown as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
		});

		const { serverOutdir } = getServerBundleOutputPaths(appConfig);
		const manifest = JSON.parse(
			fileSystem.readFileSync(path.join(serverOutdir, 'server-modules.json')).toString(),
		) as {
			views?: string[];
		};
		assert.deepEqual(manifest.views, ['src/pages/latest.html']);
	});

	it('defaults omitted rootDir to the project cwd after emitting the config', async () => {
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

		const staticSiteGenerator = { run: async () => {} } as unknown as StaticSiteGenerator;
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			needsServerBundle: true,
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
		});

		const { serverOutdir } = getServerBundleOutputPaths(appConfig);
		const emittedConfigPath = path.join(serverOutdir, EMITTED_ECO_CONFIG_FILENAME);
		const loadedConfig = await loadEcoPagesConfig({ cwd: rootDir, configFile: emittedConfigPath });
		assert.equal(loadedConfig.rootDir, rootDir);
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
			staticSiteGenerator: { run: async () => {} } as unknown as StaticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			needsServerBundle: true,
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
		});

		const { serverEntryPath, serverOutdir } = getServerBundleOutputPaths(appConfig);
		assert.equal(serverOutdir, path.join(rootDir, 'build', 'server'));
		assert.equal(resolveProductionServerEntry(rootDir, 'build'), serverEntryPath);
		assert.equal(resolveProductionServerEntry(rootDir, 'dist'), undefined);
		assert.equal(
			resolveEcoConfigPath({ cwd: rootDir, preferEmitted: true, distDir: 'build' }),
			path.join(serverOutdir, EMITTED_ECO_CONFIG_FILENAME),
		);
		assert.doesNotThrow(() =>
			assertProductionConfigIdentity(rootDir, path.join(serverOutdir, EMITTED_ECO_CONFIG_FILENAME), {
				distDir: 'build',
			}),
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

	it('keeps the emitted config import.meta on its source folder, relative to dist/server', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-build-import-meta-')));
		tempDirs.push(rootDir);
		process.chdir(rootDir);

		const entryPath = path.join(rootDir, 'app.ts');
		const configPath = path.join(rootDir, 'eco.config.ts');
		writeFileSync(entryPath, 'export const ready = true;\n', 'utf8');
		writeFileSync(
			configPath,
			`export default { rootDir: import.meta.dirname, baseUrl: 'http://test-import-meta.com' };\n`,
			'utf8',
		);

		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false }, distDir: 'dist', workDir: '.eco' },
			{ configFilePath: configPath, globalScriptResolution: 'browser-build' },
		);

		const staticSiteGenerator = { run: async () => {} } as unknown as StaticSiteGenerator;
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			needsServerBundle: true,
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
		});

		const { serverOutdir } = getServerBundleOutputPaths(appConfig);
		const emittedConfigPath = path.join(serverOutdir, EMITTED_ECO_CONFIG_FILENAME);
		assert.equal(fileSystem.exists(emittedConfigPath), true, 'emitted eco.config.mjs should exist');

		const importedModule = await importByRealPath<{ default: { rootDir: string } }>(emittedConfigPath);
		const configObj = importedModule.default;
		assert.equal(
			path.fromNative(realpathSync(configObj.rootDir)),
			path.fromNative(realpathSync(rootDir)),
			'the graph runs the config to build, so its import.meta.dirname names its source folder',
		);
		assert.match(
			readFileSync(emittedConfigPath, 'utf8'),
			/resolve\(import\.meta\.dirname, "\.\.\/\.\."\)/u,
			'the folder is relative to the emitted file, so it holds when dist/ moves with the app',
		);

		const loaded = await loadEcoPagesConfig({ configFile: emittedConfigPath, cwd: rootDir });
		assert.equal(
			path.fromNative(realpathSync(loaded.rootDir)),
			path.fromNative(realpathSync(rootDir)),
			'finalization remaps the emitted config root to the directory that contains dist/',
		);
	});

	it('supports dist-only deployment and validates config identity', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-dist-only-')));
		tempDirs.push(rootDir);
		process.chdir(rootDir);

		const entryPath = path.join(rootDir, 'app.ts');
		const configPath = path.join(rootDir, 'eco.config.ts');
		const configSource = `export default { rootDir: import.meta.dirname, baseUrl: 'http://dist-only.com' };\n`;
		writeFileSync(entryPath, 'export const ready = true;\n', 'utf8');
		writeFileSync(configPath, configSource, 'utf8');

		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false }, distDir: 'dist', workDir: '.eco' },
			{ configFilePath: configPath, globalScriptResolution: 'browser-build' },
		);

		const staticSiteGenerator = { run: async () => {} } as unknown as StaticSiteGenerator;
		const builder = new ServerStaticBuilder({
			appConfig,
			runtime: requireAppRuntime(appConfig),
			staticSiteGenerator,
			serveOptions: { hostname: '127.0.0.1', port: 3000 },
			entryFile: 'app.ts',
			needsServerBundle: true,
		});

		await builder.build(undefined, {
			router: { templateRoutes: [] } as unknown as RouteRegistry,
			routeRendererFactory: {} as StaticGenerationRendererResolver,
			importServerModule: async () => ({}),
		});

		const expectedEmittedConfig = path.join(rootDir, 'dist', 'server', EMITTED_ECO_CONFIG_FILENAME);
		const emittedConfigSource = readFileSync(expectedEmittedConfig, 'utf8');

		assert.throws(() => {
			assertProductionConfigIdentity(rootDir, configPath, { distDir: 'dist' });
		}, /Ecopages config mismatch/);
		writeFileSync(configPath, `${configSource}\nexport const changedAfterBuild = true;\n`, 'utf8');
		assert.doesNotThrow(() => {
			assertProductionConfigIdentity(rootDir, expectedEmittedConfig, { distDir: 'dist' });
		});
		writeFileSync(configPath, configSource, 'utf8');

		writeFileSync(expectedEmittedConfig, `${emittedConfigSource}\nexport const tampered = true;\n`, 'utf8');
		assert.throws(() => {
			assertProductionConfigIdentity(rootDir, expectedEmittedConfig, { distDir: 'dist' });
		}, /Ecopages config mismatch/);
		writeFileSync(expectedEmittedConfig, emittedConfigSource, 'utf8');

		// Simulate dist-only deployment by removing the source eco.config.ts and app.ts
		rmSync(configPath);
		rmSync(entryPath);

		const resolvedConfigPath = resolveEcoConfigPath({ cwd: rootDir, preferEmitted: true, distDir: 'dist' });
		assert.equal(resolvedConfigPath, expectedEmittedConfig);

		// Must not throw for standard bundled config deployment
		assert.doesNotThrow(() => {
			assertProductionConfigIdentity(rootDir, resolvedConfigPath, { distDir: 'dist' });
		});

		// Explicit mismatch with a non-existent or different config should throw
		assert.throws(() => {
			assertProductionConfigIdentity(rootDir, path.join(rootDir, 'other.config.ts'), {
				distDir: 'dist',
			});
		}, /Ecopages config mismatch/);
	});
});
