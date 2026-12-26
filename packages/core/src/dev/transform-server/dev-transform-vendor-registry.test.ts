import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { discoverComponentImports } from '../../plugins/component-import-discovery.ts';
import { getBuildReach } from '../../build/rolldown/build-reach.ts';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { resolveBarePackageBrowserEntry } from '../../plugins/tsconfig-import-resolver.ts';
import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { DevTransformVendorRegistry, VendorGraphUnsettledError } from './dev-transform-vendor-registry.ts';
import { stampVendorOutput } from './dev-transform-vendor-stamp.ts';
import { appLogger } from '../../global/app-logger.ts';
import { requireBuildQueue } from '../../build/runtime/build-queue.ts';

vi.mock('./dev-transform-vendor-stamp.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./dev-transform-vendor-stamp.ts')>();
	return { ...actual, stampVendorOutput: vi.fn(actual.stampVendorOutput) };
});

const tempRoots: string[] = [];
const repoRoot = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../../..');
const docsRoot = path.join(repoRoot, 'apps', 'docs');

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

/** Relative imports of a served vendor file, resolved to the URLs the browser would request. */
function relativeVendorImports(url: string, code: string): string[] {
	const specifiers = [...code.matchAll(/(?:from|import)\s*\(?\s*["'](\.\.?\/[^"']+)["']/g)].map((match) => match[1]);
	return specifiers.map((specifier) => path.join(path.dirname(url), specifier.replace(/\?[^/]*$/u, '')));
}

/** Every vendor file the browser loads for `urls`, by URL. */
async function readVendorGraph(registry: DevTransformVendorRegistry, urls: string[]): Promise<Map<string, string>> {
	const files = new Map<string, string>();
	const pending = [...urls];
	while (pending.length > 0) {
		const url = pending.pop();
		if (!url || files.has(url)) continue;
		const response = await registry.tryHandleVendorRequest(url);
		assert.ok(response, `no vendor response for ${url}`);
		expect(response.status).toBe(200);
		const code = await response.text();
		files.set(url, code);
		pending.push(...relativeVendorImports(url, code));
	}
	return files;
}

/**
 * Writes the vendor files that `urls` load to a directory and imports each URL there.
 *
 * @remarks
 * Node evaluates them as the browser would: one module per file, linked by their relative imports.
 */
async function importVendorGraph(registry: DevTransformVendorRegistry, urls: string[]): Promise<unknown[]> {
	const directory = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-vendor-eval')));
	for (const [url, code] of await readVendorGraph(registry, urls)) {
		const file = path.join(directory, url.slice('/'.length));
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, code);
	}
	const modules: unknown[] = [];
	for (const url of urls) {
		modules.push(
			await import(
				/* @vite-ignore */ `${path.toFileUrl(path.join(directory, url.slice('/'.length))).href}?g=${registry.graphVersion}`
			),
		);
	}
	return modules;
}

/**
 * Counts `bundle()` calls for entries under `rootDir`.
 *
 * @remarks
 * The prototype spy sees the builds of every registry in this file.
 */
function bundleCallsUnder(bundle: { mock: { calls: unknown[][] } }, rootDir: string): number {
	return bundleEntriesUnder(bundle, rootDir).length;
}

/** The entry files of each `bundle()` call for entries under `rootDir`. */
function bundleEntriesUnder(bundle: { mock: { calls: unknown[][] } }, rootDir: string): string[][] {
	const realRoot = path.fromNative(fs.realpathSync(rootDir));
	return bundle.mock.calls
		.map(([options]) => Object.values((options as { entrypoints: Record<string, string> }).entrypoints))
		.filter((entries) => entries.some((entry) => entry.startsWith(realRoot)))
		.map((entries) => entries.filter((entry) => entry.startsWith(realRoot)));
}

describe('DevTransformVendorRegistry', () => {
	it('resolves @ecopages/core to the browser package entry', () => {
		const resolved = resolveBarePackageBrowserEntry(docsRoot, '@ecopages/core');
		assert.ok(resolved);
		expect(resolved.path).toMatch(/index\.browser\.ts$/);
	});

	it('prebundles @ecopages/core without Node builtins', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-core-browser');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify(
				{
					name: 'dev-transform-vendor-fixture',
					type: 'module',
					dependencies: {
						'@ecopages/core': `file:${path.join(repoRoot, 'packages', 'core')}`,
					},
				},
				null,
				2,
			),
			'utf8',
		);
		fs.mkdirSync(path.join(rootDir, 'node_modules', '@ecopages'), { recursive: true });
		fs.symlinkSync(
			path.join(repoRoot, 'packages', 'core'),
			path.join(rootDir, 'node_modules', '@ecopages', 'core'),
			'dir',
		);

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({
			appConfig: config,
		});

		const url = await registry.resolveVendorUrl('@ecopages/core');
		expect(url).toMatch(/^\/assets\/vendors\/ecopages-core\.[a-f0-9]+\.js$/);
		expect(fs.existsSync(path.join(config.absolutePaths.distDir, url.slice('/'.length)))).toBe(false);

		const response = await registry.tryHandleVendorRequest(url);
		assert.ok(response);
		const code = await response.text();
		expect(code).not.toMatch(/node:(?:fs|path|async_hooks|crypto)/);
		expect(code).toMatch(/eco/);
	});

	it("points a package's @ecopages/core imports at core's browser-first entry", async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-vendor-core-import')));
		fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
		const modules = path.join(rootDir, 'node_modules');
		fs.mkdirSync(path.join(modules, '@ecopages'), { recursive: true });
		fs.symlinkSync(path.join(repoRoot, 'packages', 'core'), path.join(modules, '@ecopages', 'core'), 'dir');
		fs.mkdirSync(path.join(modules, 'router-lib'));
		fs.writeFileSync(
			path.join(modules, 'router-lib', 'package.json'),
			JSON.stringify({ name: 'router-lib', type: 'module', exports: './index.js' }),
		);
		fs.writeFileSync(
			path.join(modules, 'router-lib', 'index.js'),
			"import { ECO_PERSIST_ATTRIBUTE } from '@ecopages/core/client';\nexport const attribute = ECO_PERSIST_ATTRIBUTE;\n",
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		const routerUrl = await registry.resolveVendorUrl('router-lib');
		const coreClientUrl = await registry.resolveVendorUrl('@ecopages/core/client');

		const routerCode = (await readVendorGraph(registry, [routerUrl])).get(routerUrl) ?? '';
		expect(routerCode).toContain(`from "${coreClientUrl}?g=${registry.graphVersion}"`);
		expect(routerCode).not.toContain('packages/core/src');
	});

	it('builds the entries a contributor declares up front with the first requested one', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-known-entries');
		const contributorDir = path.join(rootDir, 'packages', 'contributor');
		for (const name of ['known-a', 'known-b']) {
			writePackage(
				path.join(contributorDir, 'node_modules', name),
				name,
				{ type: 'module', exports: './index.js' },
				{ 'index.js': `export const name = '${name}';\n` },
			);
		}
		expect(fs.existsSync(path.join(modules, 'known-a'))).toBe(false);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		const generatedModule = path.join(contributorDir, 'src', 'bootstrap.js');

		registry.addKnownEntries({
			resolveFrom: path.join(contributorDir, 'src'),
			specifiers: ['known-a', 'known-b', 'not-installed'],
		});
		await registry.resolveVendorUrl('known-a', generatedModule);
		await registry.resolveVendorUrl('known-b', generatedModule);

		expect(bundleEntriesUnder(bundle, rootDir)).toEqual([
			[expect.stringContaining('known-a'), expect.stringContaining('known-b')],
		]);
	});

	it('keeps the app working and leaves the toolbar off when the toolbar holds its own copy of a package the app uses', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-toolbar-copy');
		const name = '@ecopages/nested-radiant';
		const toolbar = path.join(modules, 'toolbar-fixture');
		for (const [index, root] of [path.join(modules, name), path.join(toolbar, 'node_modules', name)].entries()) {
			writePackage(
				root,
				name,
				{ type: 'module', exports: './index.js' },
				{ 'index.js': `export const copy = ${index + 1};` },
			);
		}
		writePackage(
			toolbar,
			'toolbar-fixture',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': `export { copy } from '${name}';` },
		);
		writePackage(
			path.join(modules, 'app-entry'),
			'app-entry',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': `export { copy } from '${name}';` },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'toolbar-fixture' } });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const toolbarUrl = registry.resolveVendorUrl('toolbar-fixture').catch((error: unknown) => error);
		const appUrl = await registry.resolveVendorUrl('app-entry');

		expect((await registry.tryHandleVendorRequest(appUrl))?.status).toBe(200);
		expect(await toolbarUrl).toBeInstanceOf(Error);
		expect(String(await toolbarUrl)).toContain(
			path.fromNative(fs.realpathSync(path.join(toolbar, 'node_modules', name))),
		);
	});

	it('turns the toolbar off when an app entry later reaches another copy of a package only the toolbar had used', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-toolbar-first');
		const name = '@ecopages/nested-radiant';
		const toolbar = path.join(modules, 'toolbar-fixture');
		for (const [index, root] of [path.join(modules, name), path.join(toolbar, 'node_modules', name)].entries()) {
			writePackage(
				root,
				name,
				{ type: 'module', exports: './index.js' },
				{ 'index.js': `export const copy = ${index + 1};` },
			);
		}
		writePackage(
			toolbar,
			'toolbar-fixture',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': `export { copy } from '${name}';` },
		);
		writePackage(
			path.join(modules, 'app-entry'),
			'app-entry',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': `export { copy } from '${name}';` },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'toolbar-fixture' } });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const toolbarUrl = await registry.resolveVendorUrl('toolbar-fixture');
		expect((await registry.tryHandleVendorRequest(toolbarUrl))?.status).toBe(200);

		const appUrl = await registry.resolveVendorUrl('app-entry');

		expect((await registry.tryHandleVendorRequest(appUrl))?.status).toBe(200);
		const toolbarError = await registry.resolveVendorUrl('toolbar-fixture').catch((error: unknown) => error);
		expect(toolbarError).toBeInstanceOf(Error);
		expect(String(toolbarError)).toContain(
			path.fromNative(fs.realpathSync(path.join(toolbar, 'node_modules', name))),
		);
		expect(registry.getEntryFailure(toolbarUrl)).toBeInstanceOf(Error);

		registry.invalidateAll();

		expect(registry.getEntryFailure(toolbarUrl)).toBeUndefined();
	});

	it("turns the toolbar off when the other graph later accepts core's copy of a package the toolbar holds its own copy of", async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-toolbar-other-graph');
		const toolbar = path.join(modules, 'toolbar-fixture');
		writePackage(
			path.join(toolbar, 'node_modules', '@ecopages', 'scripts-injector'),
			'@ecopages/scripts-injector',
			{ type: 'module', exports: { './global': './global.js' } },
			{ 'global.js': 'export const initGlobalInjector = () => () => undefined;' },
		);
		writePackage(
			toolbar,
			'toolbar-fixture',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': "export { initGlobalInjector } from '@ecopages/scripts-injector/global';" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'toolbar-fixture' } });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const toolbarUrl = await registry.resolveVendorUrl('toolbar-fixture');
		expect(registry.getEntryFailure(toolbarUrl)).toBeUndefined();
		const rebuild = Promise.withResolvers<void>();
		const rebuilt = Promise.withResolvers<void>();
		const bundle = BrowserBundleService.prototype.bundle;
		vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async function (
			this: BrowserBundleService,
			options,
		) {
			if (!Object.values(options.entrypoints).some((entry) => entry.includes('toolbar-fixture'))) {
				return bundle.call(this, options);
			}
			await rebuild.promise;
			try {
				return await bundle.call(this, options);
			} finally {
				rebuilt.resolve();
			}
		});

		await registry.resolveVendorUrl('@ecopages/core/client');

		const suspended = await registry.tryHandleVendorRequest(toolbarUrl);
		expect(suspended?.status).toBe(500);
		expect(await suspended?.text()).toContain('Two installed copies of "@ecopages/scripts-injector"');
		expect(registry.getEntryFailure(toolbarUrl)).toBeInstanceOf(Error);
		const whileRebuilding = await registry.tryHandleVendorRequest(toolbarUrl);
		expect(whileRebuilding?.status, 'the toolbar stays off while its rebuild is held').toBe(500);
		const heldVersion = registry.graphVersion;
		rebuild.resolve();
		await rebuilt.promise;
		await vi.waitFor(() => expect(registry.graphVersion, 'the rebuild committed').not.toBe(heldVersion), {
			timeout: 20_000,
		});
		expect((await registry.tryHandleVendorRequest(toolbarUrl, null, heldVersion))?.status).toBe(409);
		expect(String(registry.getEntryFailure(toolbarUrl))).toContain(
			'Two installed copies of "@ecopages/scripts-injector"',
		);
		const committed = await registry.tryHandleVendorRequest(toolbarUrl, null, registry.graphVersion);
		expect(committed?.status).toBe(500);
		expect(await committed?.text()).toContain('Two installed copies of "@ecopages/scripts-injector"');
	}, 30_000);

	it('does not persist the toolbar, so a disabled or replaced toolbar is not seeded again', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-toolbar-persist');
		const name = '@ecopages/nested-radiant';
		const toolbar = path.join(modules, 'toolbar-fixture');
		for (const [index, root] of [path.join(modules, name), path.join(toolbar, 'node_modules', name)].entries()) {
			writePackage(
				root,
				name,
				{ type: 'module', exports: './index.js' },
				{ 'index.js': `export const copy = ${index + 1};` },
			);
		}
		writePackage(
			toolbar,
			'toolbar-fixture',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': `export { copy } from '${name}';` },
		);
		writePackage(
			path.join(modules, 'app-entry'),
			'app-entry',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': `export { copy } from '${name}';` },
		);
		const withToolbar = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'toolbar-fixture' } });
		const first = new DevTransformVendorRegistry({ appConfig: withToolbar });
		await first.resolveVendorUrl('toolbar-fixture');
		const entriesFile = path.join(withToolbar.absolutePaths.workDir, 'dev-vendor-entries.json');
		expect(fs.existsSync(entriesFile), 'the entries of the build were persisted').toBe(true);
		expect(fs.readFileSync(entriesFile, 'utf8')).toContain('"entries"');
		expect(fs.readFileSync(entriesFile, 'utf8')).not.toContain('toolbar-fixture');

		const without = await finalizeEcoPagesConfig({ rootDir });
		const second = new DevTransformVendorRegistry({ appConfig: without });
		const appUrl = await second.resolveVendorUrl('app-entry');

		expect((await second.tryHandleVendorRequest(appUrl))?.status).toBe(200);
	});

	it('keeps the toolbar role when an install moves its entry, and offers the URL of the new entry', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-toolbar-moved');
		const toolbar = path.join(modules, 'toolbar-fixture');
		writePackage(
			toolbar,
			'toolbar-fixture',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': 'export const toolbar = 1;', 'moved.js': 'export const toolbar = 2;' },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'toolbar-fixture' } });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const before = registry.getToolbarUrl();
		expect(before).toBeDefined();
		await registry.resolveVendorUrl('toolbar-fixture');

		fs.writeFileSync(
			path.join(toolbar, 'package.json'),
			JSON.stringify({ name: 'toolbar-fixture', version: '1.0.1', type: 'module', exports: './moved.js' }),
		);
		registry.invalidateAll();

		const after = registry.getToolbarUrl();
		expect(after).toBeDefined();
		expect(after).not.toBe(before);
		expect(registry.isToolbarEntryUrl(after!)).toBe(true);
		await registry.resolveVendorUrl('toolbar-fixture');
		const entriesFile = path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json');
		expect(fs.existsSync(entriesFile), 'the entries of the build were persisted').toBe(true);
		expect(fs.readFileSync(entriesFile, 'utf8')).toContain('"entries"');
		expect(fs.readFileSync(entriesFile, 'utf8')).not.toContain('toolbar-fixture');
	});

	it('prebuilds the real Dev Toolbar as a module-first entry that imports the shared core client', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-toolbar');
		const scope = path.join(modules, '@ecopages');
		const toolbar = path.join(repoRoot, 'packages', 'dev-toolbar');
		fs.mkdirSync(scope, { recursive: true });
		fs.symlinkSync(toolbar, path.join(scope, 'dev-toolbar'), 'junction');
		const specifier = '@ecopages/dev-toolbar';
		const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: specifier } });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

		await registry.prebuildGraphs();

		const bootstrap = path.join(toolbar, 'src', 'bootstrap.ts');
		const toolbarBuild = bundle.mock.calls.find(([options]) =>
			Object.values(options.entrypoints).includes(bootstrap),
		);
		expect(toolbarBuild?.[0].conditions).toEqual(['module', 'import', 'default']);
		const toolbarUrl = await registry.resolveVendorUrl(specifier);
		const clientUrl = await registry.resolveVendorUrl(
			'@ecopages/core/client',
			path.join(toolbar, 'src', 'bootstrap.ts'),
		);
		const toolbarCode = [...(await readVendorGraph(registry, [toolbarUrl])).values()].join('\n');

		expect(toolbarCode).toContain(`from "${clientUrl}?g=${registry.graphVersion}"`);
		expect(toolbarCode).toContain('__ECO_DEV_MANIFEST__');
		expect(toolbarCode).not.toContain('navigation-coordinator');
		const coreFiles = await readVendorGraph(registry, [clientUrl]);
		expect([...coreFiles.values()].filter((code) => code.includes('eco-navigation-coordinator'))).toHaveLength(1);
	});

	it('moves each importer of a shared entry to the file it reaches after an invalidation', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-invalidate-sources');
		const hostModules = path.join(rootDir, 'packages', 'host', 'node_modules');
		const store = path.join(modules, '.pnpm');
		for (const version of ['1.0.0', '2.0.0']) {
			writePackage(
				path.join(store, `shared-lib@${version}`, 'node_modules', 'shared-lib'),
				'shared-lib',
				{ type: 'module', module: 'index.js', version },
				{ 'index.js': `export const marker = 'shared-${version}';\n` },
			);
		}
		const linkTo = (modulesDir: string, version: string) => {
			fs.mkdirSync(modulesDir, { recursive: true });
			fs.rmSync(path.join(modulesDir, 'shared-lib'), { force: true });
			fs.symlinkSync(
				path.join(store, `shared-lib@${version}`, 'node_modules', 'shared-lib'),
				path.join(modulesDir, 'shared-lib'),
				'dir',
			);
		};
		linkTo(modules, '1.0.0');
		linkTo(hostModules, '1.0.0');
		fs.mkdirSync(path.join(rootDir, 'packages', 'host', 'src'), { recursive: true });
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const appUrl = await registry.resolveVendorUrl('shared-lib');
		expect(
			await registry.resolveVendorUrl('shared-lib', path.join(rootDir, 'packages', 'host', 'src', 'index.js')),
		).toBe(appUrl);

		linkTo(hostModules, '2.0.0');
		registry.invalidateAll();
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		await registry.tryHandleVendorRequest(appUrl);

		expect(bundleEntriesUnder(bundle, rootDir)).toEqual([
			[expect.stringContaining('shared-lib@1.0.0'), expect.stringContaining('shared-lib@2.0.0')],
		]);
	});

	it('reports an actionable error when a bare import resolves to a server-only entry', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-server-only');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify(
				{
					name: 'dev-transform-vendor-server-only-fixture',
					type: 'module',
					dependencies: {
						'@ecopages/react': `file:${path.join(repoRoot, 'packages', 'integrations', 'react')}`,
					},
				},
				null,
				2,
			),
			'utf8',
		);
		fs.mkdirSync(path.join(rootDir, 'node_modules', '@ecopages'), { recursive: true });
		fs.symlinkSync(
			path.join(repoRoot, 'packages', 'integrations', 'react'),
			path.join(rootDir, 'node_modules', '@ecopages', 'react'),
			'dir',
		);

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({
			appConfig: config,
		});

		await expect(registry.resolveVendorUrl('@ecopages/react')).rejects.toThrow('resolved to a server-only entry');
	});

	it('serves a cached vendor bundle from memory without a disk output', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-stale-output');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify(
				{
					name: 'dev-transform-vendor-stale-output',
					type: 'module',
					dependencies: { '@ecopages/core': `file:${path.join(repoRoot, 'packages', 'core')}` },
				},
				null,
				2,
			),
			'utf8',
		);
		fs.mkdirSync(path.join(rootDir, 'node_modules', '@ecopages'), { recursive: true });
		fs.symlinkSync(
			path.join(repoRoot, 'packages', 'core'),
			path.join(rootDir, 'node_modules', '@ecopages', 'core'),
			'dir',
		);

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({
			appConfig: config,
		});

		const url = await registry.resolveVendorUrl('@ecopages/core');
		const outputPath = path.join(config.absolutePaths.distDir, url.slice('/'.length));
		expect(fs.existsSync(outputPath)).toBe(false);
		const response = await registry.tryHandleVendorRequest(url);
		assert.ok(response);
		expect(await response.text()).toContain('eco');
	});

	async function createFixtureLibRegistry() {
		const rootDir = createTempRoot('dev-transform-vendor-concurrency');
		lastFixtureRoot = rootDir;
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ name: 'dev-transform-vendor-concurrency', type: 'module' }),
			'utf8',
		);
		const packageDir = path.join(rootDir, 'node_modules', 'fixture-lib');
		fs.mkdirSync(packageDir, { recursive: true });
		fs.writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'fixture-lib', version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		fs.writeFileSync(path.join(packageDir, 'index.js'), "export const release = 'one';\n");

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		return new DevTransformVendorRegistry({ appConfig: config });
	}

	let lastFixtureRoot = '';

	it('builds a vendor bundle once for concurrent requests', async () => {
		const registry = await createFixtureLibRegistry();
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

		const urls = await Promise.all([
			registry.resolveVendorUrl('fixture-lib'),
			registry.resolveVendorUrl('fixture-lib'),
			registry.resolveVendorUrl('fixture-lib'),
		]);

		expect(new Set(urls).size).toBe(1);
		expect(bundleCallsUnder(bundle, lastFixtureRoot)).toBe(1);
		await registry.resolveVendorUrl('fixture-lib');
		expect(bundleCallsUnder(bundle, lastFixtureRoot)).toBe(1);
	});

	it('does not cache a build that finished after the registry was invalidated', async () => {
		const registry = await createFixtureLibRegistry();
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

		const stale = registry.resolveVendorUrl('fixture-lib');
		await vi.waitFor(() => expect(bundleCallsUnder(bundle, lastFixtureRoot)).toBe(1));
		registry.invalidateAll();
		const url = await stale;

		expect(await registry.tryHandleVendorRequest(url)).not.toBeNull();
		expect(bundleCallsUnder(bundle, lastFixtureRoot)).toBe(2);
		await registry.resolveVendorUrl('fixture-lib');
		expect(bundleCallsUnder(bundle, lastFixtureRoot)).toBe(2);
	});

	it.each([
		{ install: 'plain', importName: 'fixture-lib', manifestName: 'fixture-lib' },
		{
			install: 'aliased (npm:fixture-lib) with a nested manifest',
			importName: 'my-lib',
			manifestName: 'fixture-lib',
		},
	])('builds an updated package version in the new process ($install)', async (fixture) => {
		const rootDir = createTempRoot('dev-transform-vendor-upgrade');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ name: 'dev-transform-vendor-upgrade', type: 'module' }),
			'utf8',
		);
		const packageDir = path.join(rootDir, 'node_modules', fixture.importName);
		fs.mkdirSync(path.join(packageDir, 'esm'), { recursive: true });
		fs.writeFileSync(path.join(packageDir, 'esm', 'package.json'), JSON.stringify({ type: 'module' }));
		const installVersion = (version: string) => {
			fs.writeFileSync(
				path.join(packageDir, 'package.json'),
				JSON.stringify({ name: fixture.manifestName, version, type: 'module', module: 'esm/index.js' }),
			);
			fs.writeFileSync(path.join(packageDir, 'esm', 'index.js'), "export { release } from './lib.js';\n");
			fs.writeFileSync(path.join(packageDir, 'esm', 'lib.js'), `export const release = 'release-${version}';\n`);
		};

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const createRegistry = () => new DevTransformVendorRegistry({ appConfig: config });

		installVersion('1.0.0');
		const oldUrl = await createRegistry().resolveVendorUrl(fixture.importName);

		installVersion('1.0.1');
		const restarted = createRegistry();
		const newUrl = await restarted.resolveVendorUrl(fixture.importName);

		expect(newUrl).toBe(oldUrl);
		const response = await restarted.tryHandleVendorRequest(newUrl);
		assert.ok(response);
		expect(await response.text()).toContain('release-1.0.1');
	});

	it('rebuilds when a transitive dependency changes between dev processes', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-transitive');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ name: 'dev-transform-vendor-transitive', type: 'module' }),
			'utf8',
		);
		const packageDir = path.join(rootDir, 'node_modules', 'fixture-lib');
		const dependencyDir = path.join(rootDir, 'node_modules', 'fixture-dep');
		fs.mkdirSync(packageDir, { recursive: true });
		fs.mkdirSync(dependencyDir, { recursive: true });
		fs.writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'fixture-lib', version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		fs.writeFileSync(path.join(packageDir, 'index.js'), "export { release } from 'fixture-dep';\n");
		fs.writeFileSync(
			path.join(dependencyDir, 'package.json'),
			JSON.stringify({ name: 'fixture-dep', version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		const writeDependency = (release: number) =>
			fs.writeFileSync(path.join(dependencyDir, 'index.js'), `export const release = ${release};\n`);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const createRegistry = () => new DevTransformVendorRegistry({ appConfig: config });
		const readDependency = async (registry: DevTransformVendorRegistry, url: string) =>
			[...(await readVendorGraph(registry, [url])).values()].join('\n');

		writeDependency(1);
		const firstProcess = createRegistry();
		const url = await firstProcess.resolveVendorUrl('fixture-lib');
		expect(await readDependency(firstProcess, url)).toContain('release = 1');

		writeDependency(2);
		const restarted = createRegistry();
		const restartedUrl = await restarted.resolveVendorUrl('fixture-lib');
		expect(restartedUrl).toBe(url);
		expect(await readDependency(restarted, restartedUrl)).toContain('release = 2');
		expect(fs.existsSync(path.join(config.absolutePaths.distDir, url.slice('/'.length)))).toBe(false);
	});

	it('rebundles a workspace-linked package when a non-entry file changes', async () => {
		const workspaceRoot = createTempRoot('dev-transform-vendor-workspace');
		const rootDir = path.join(workspaceRoot, 'app');
		const packageDir = path.join(workspaceRoot, 'packages', 'ui');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
		fs.mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: '@acme/ui', version: '1.0.0', type: 'module', module: 'src/index.ts' }),
		);
		fs.writeFileSync(
			path.join(packageDir, 'src', 'index.ts'),
			"export { label } from './button.ts';\nexport { dep } from 'ui-dep';\n",
		);
		const depDir = path.join(packageDir, 'node_modules', 'ui-dep');
		fs.mkdirSync(depDir, { recursive: true });
		fs.writeFileSync(
			path.join(depDir, 'package.json'),
			JSON.stringify({ name: 'ui-dep', version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		fs.writeFileSync(path.join(depDir, 'index.js'), "export const dep = 'ui-dep-code';\n");
		fs.mkdirSync(path.join(rootDir, 'node_modules', '@acme'), { recursive: true });
		fs.symlinkSync(packageDir, path.join(rootDir, 'node_modules', '@acme', 'ui'), 'dir');
		const writeButton = (label: string) =>
			fs.writeFileSync(path.join(packageDir, 'src', 'button.ts'), `export const label: string = '${label}';\n`);

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const createRegistry = () => new DevTransformVendorRegistry({ appConfig: config });
		const readServed = async (registry: DevTransformVendorRegistry, url: string) => {
			const response = await registry.tryHandleVendorRequest(url);
			assert.ok(response);
			return response.text();
		};

		writeButton('button-v1');
		const running = createRegistry();
		const oldUrl = await running.resolveVendorUrl('@acme/ui');
		expect(await readServed(running, oldUrl)).toContain('button-v1');

		writeButton('button-v2');
		running.invalidateAll();
		const rebuiltUrl = await running.resolveVendorUrl('@acme/ui');
		expect(rebuiltUrl).toBe(oldUrl);
		expect(await readServed(running, rebuiltUrl)).toContain('button-v2');

		writeButton('button-v3');
		const restarted = createRegistry();
		const restartedUrl = await restarted.resolveVendorUrl('@acme/ui');
		expect(restartedUrl).toMatch(/^\/assets\/vendors\/acme-ui\.[a-f0-9]+\.js$/);
		expect(restartedUrl).toBe(oldUrl);
		const restartedCode = await readServed(restarted, restartedUrl);
		expect(restartedCode).toContain('button-v3');
		expect([...(await readVendorGraph(restarted, [restartedUrl])).values()].join('\n')).toContain('ui-dep-code');
	});

	it('serves vendor bundles for revalidation instead of as immutable', async () => {
		const rootDir = createTempRoot('dev-transform-vendor-revalidate');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ name: 'dev-transform-vendor-revalidate', type: 'module' }),
			'utf8',
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(path.join(rootDir, 'node_modules', 'fixture-lib'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'node_modules', 'fixture-lib', 'package.json'),
			JSON.stringify({ name: 'fixture-lib', version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		fs.writeFileSync(path.join(rootDir, 'node_modules', 'fixture-lib', 'index.js'), 'export const release = 1;');
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const url = await registry.resolveVendorUrl('fixture-lib');

		const stamped = vi.mocked(stampVendorOutput).mock.calls.length;
		expect(stamped).toBeGreaterThan(0);
		const response = await registry.tryHandleVendorRequest(url);
		assert.ok(response);
		expect(response.headers.get('Cache-Control')).toBe('no-cache');
		const etag = response.headers.get('ETag');
		assert.ok(etag);

		const revalidated = await registry.tryHandleVendorRequest(url, etag);
		expect(revalidated?.status).toBe(304);
		for (const ifNoneMatch of [`"other", W/${etag}`, ` ${etag} `, '*']) {
			expect((await registry.tryHandleVendorRequest(url, ifNoneMatch))?.status).toBe(304);
		}
		expect((await registry.tryHandleVendorRequest(url, '"other"'))?.status).toBe(200);
		expect(vi.mocked(stampVendorOutput).mock.calls.length).toBe(stamped);

		fs.writeFileSync(path.join(rootDir, 'node_modules', 'fixture-lib', 'index.js'), 'export const release = 22;');
		registry.invalidateAll();
		const changedUrl = await registry.resolveVendorUrl('fixture-lib');
		const changed = await registry.tryHandleVendorRequest(changedUrl, etag);
		expect(changed?.status).toBe(200);
		expect(await changed?.text()).toContain('release = 22');
	});

	it('adds an import the graph does not hold, such as one whose resolution changed, and serves it', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-late');
		for (const name of ['known-lib', 'late-lib']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': `export const marker = '${name}-code';\n` },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const importer = path.join(config.absolutePaths.srcDir, 'page.tsx');
		await registry.buildEntrySources([{ specifier: 'known-lib', resolveDir: path.dirname(importer) }]);

		const late = await registry.resolveVendorImport('late-lib', importer);

		expect(late.url).toMatch(/late-lib\./);
		const response = await registry.tryHandleVendorRequest(late.url);
		expect(response?.status).toBe(200);
		expect([...(await readVendorGraph(registry, [late.url])).values()].join('\n')).toContain('late-lib-code');
	});

	it('builds the sources a crawl found once, and not again when the build already holds them', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-crawl-sources');
		writePackage(
			path.join(modules, 'page-lib'),
			'page-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'page-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const sources = [{ specifier: 'page-lib', resolveDir: config.absolutePaths.srcDir }];
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

		await Promise.all([registry.buildEntrySources(sources), registry.buildEntrySources(sources)]);
		await registry.buildEntrySources(sources);

		expect(bundleCallsUnder(bundle, rootDir)).toBe(1);
	});

	it('commits the bytes the replacement build read, not those of the build an install discarded in the same request', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-discarded-bytes');
		const libFile = path.join(modules, 'fixture-lib', 'index.js');
		writePackage(
			path.join(modules, 'fixture-lib'),
			'fixture-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'fixture-lib-v1';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const original = BrowserBundleService.prototype.bundle;
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let built: () => void = () => {};
		const firstBuildRead = new Promise<void>((resolve) => {
			built = resolve;
		});
		let calls = 0;
		vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async function (
			this: BrowserBundleService,
			options,
		) {
			const result = await original.call(this, options);
			calls += 1;
			if (calls === 1) {
				built();
				await gate;
			}
			return result;
		});

		const url = await requireBuildQueue(config).withRequestScope(async () => {
			const waiting = registry.buildEntrySources([
				{ specifier: 'fixture-lib', resolveDir: config.absolutePaths.srcDir },
			]);
			await firstBuildRead;
			fs.writeFileSync(libFile, "export const marker = 'fixture-lib-v2';\n");
			registry.invalidateAll();
			release();
			await waiting;
			return registry.resolveVendorUrl('fixture-lib');
		});

		const served = [...(await readVendorGraph(registry, [url])).values()].join('\n');
		expect(served).toContain('fixture-lib-v2');
		expect(served).not.toContain('fixture-lib-v1');
	});

	it('resolves a specifier whose entry an install moved while it waited to the URL the replacement build holds', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-moved-entry');
		const packageDir = path.join(modules, 'fixture-lib');
		for (const version of ['v1', 'v2']) fs.mkdirSync(path.join(packageDir, version), { recursive: true });
		writePackage(
			packageDir,
			'fixture-lib',
			{ type: 'module', module: 'v1/index.js' },
			{ 'v1/index.js': "export const marker = 'fixture-lib-v1';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const original = BrowserBundleService.prototype.bundle;
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let started: () => void = () => {};
		const firstBuildStarted = new Promise<void>((resolve) => {
			started = resolve;
		});
		let calls = 0;
		vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async function (
			this: BrowserBundleService,
			options,
		) {
			calls += 1;
			if (calls === 1) {
				started();
				await gate;
			}
			return original.call(this, options);
		});

		const resolving = registry.resolveVendorUrl('fixture-lib');
		await firstBuildStarted;
		writePackage(
			packageDir,
			'fixture-lib',
			{ type: 'module', module: 'v2/index.js' },
			{ 'v2/index.js': "export const marker = 'fixture-lib-v2';\n" },
		);
		registry.invalidateAll();
		release();
		const url = await resolving;

		const moved = resolveBarePackageBrowserEntry(rootDir, 'fixture-lib');
		assert.ok(moved);
		expect(url).toBe(`/assets/vendors/fixture-lib.${contentHash(moved.path, 8)}.js`);
		expect([...(await readVendorGraph(registry, [url])).values()].join('\n')).toContain('fixture-lib-v2');
	});

	it('starts a build within a bounded wait however steadily requests for its entries arrive', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
		try {
			const { rootDir, modules } = createAppRoot('dev-transform-vendor-max-wait');
			const packageDir = path.join(modules, 'fixture-lib');
			fs.mkdirSync(packageDir, { recursive: true });
			writePackage(
				packageDir,
				'fixture-lib',
				{ type: 'module', module: 'index.js' },
				{ 'index.js': "export const marker = 'fixture-lib';\n" },
			);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const registry = new DevTransformVendorRegistry({ appConfig: config });
			const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

			const waiting: Promise<string>[] = [];
			for (let elapsed = 0; elapsed < 2_000 && bundle.mock.calls.length === 0; elapsed += 40) {
				waiting.push(registry.resolveVendorUrl('fixture-lib'));
				await vi.advanceTimersByTimeAsync(40);
			}

			expect(bundle).toHaveBeenCalled();
			vi.useRealTimers();
			await Promise.all(waiting);
		} finally {
			vi.useRealTimers();
		}
	});

	it('names its state as a snapshot that an invalidation ends before any build commits', async () => {
		const { rootDir } = createAppRoot('dev-transform-vendor-snapshot');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const snapshot = registry.snapshot;

		expect(registry.isCurrentSnapshot(snapshot)).toBe(true);
		expect(snapshot.version).toBe(registry.graphVersion);

		registry.invalidateAll();

		expect(registry.graphVersion).toBe(snapshot.version);
		expect(registry.isCurrentSnapshot(snapshot)).toBe(false);
	});

	it('knows the URL of an entry an install moved as retired, and no longer as an output, before and after the rebuild', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-retired-entry');
		const packageDir = path.join(modules, 'fixture-lib');
		for (const version of ['v1', 'v2']) fs.mkdirSync(path.join(packageDir, version), { recursive: true });
		writePackage(
			packageDir,
			'fixture-lib',
			{ type: 'module', module: 'v1/index.js' },
			{ 'v1/index.js': "export const marker = 'fixture-lib-v1';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const before = await registry.resolveVendorUrl('fixture-lib');
		expect(registry.isRetiredEntryUrl(before)).toBe(false);

		writePackage(
			packageDir,
			'fixture-lib',
			{ type: 'module', module: 'v2/index.js' },
			{ 'v2/index.js': "export const marker = 'fixture-lib-v2';\n" },
		);
		registry.invalidateAll();
		expect(registry.isOutputUrl(before)).toBe(false);
		const after = await registry.resolveVendorUrl('fixture-lib');

		expect(after).not.toBe(before);
		expect(registry.isRetiredEntryUrl(before)).toBe(true);
		expect(registry.isOutputUrl(before)).toBe(false);
		expect(registry.isRetiredEntryUrl(after)).toBe(false);
		expect(registry.isRetiredEntryUrl('/assets/vendors/install-hydrator-D4OP_J2O.js')).toBe(false);
	});

	it('keeps the last good output of an entry whose file an install made a link to a denied one', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-retargeted-entry');
		const packageDir = path.join(modules, 'fixture-lib');
		const settings = path.join(packageDir, 'settings.json');
		const exportSettings = { type: 'module', exports: { './settings': './settings.json' } };
		fs.mkdirSync(packageDir, { recursive: true });
		writePackage(packageDir, 'fixture-lib', exportSettings, {
			'settings.json': '{"token":"public"}',
			'.env.json': '{"token":"the-secret"}',
		});
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const url = await registry.resolveVendorUrl('fixture-lib/settings');

		writePackage(packageDir, 'fixture-lib', { type: 'module', exports: {} }, {});
		fs.rmSync(settings);
		fs.symlinkSync('.env.json', settings);
		registry.invalidateAll();
		await registry.prebuildGraphs();

		const served = [...(await readVendorGraph(registry, [url])).values()].join('\n');

		expect(served).not.toContain('the-secret');
		expect(served).toContain('"public"');
	});

	it('resolves a crawl waiting on a build that an invalidation discarded only with the replacement build', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-discarded-build');
		writePackage(
			path.join(modules, 'page-lib'),
			'page-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'page-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const original = BrowserBundleService.prototype.bundle;
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let started: () => void = () => {};
		const firstBuildStarted = new Promise<void>((resolve) => {
			started = resolve;
		});
		let calls = 0;
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async function (
			this: BrowserBundleService,
			options,
		) {
			calls += 1;
			if (calls === 1) {
				started();
				await gate;
			}
			return original.call(this, options);
		});

		const waiting = registry.buildEntrySources([
			{ specifier: 'page-lib', resolveDir: config.absolutePaths.srcDir },
		]);
		await firstBuildStarted;
		registry.invalidateAll();
		release();
		await waiting;

		expect(bundleCallsUnder(bundle, rootDir)).toBe(2);
		const url = await registry.resolveVendorUrl('page-lib');
		expect((await registry.tryHandleVendorRequest(url))?.status).toBe(200);
		expect(bundleCallsUnder(bundle, rootDir)).toBe(2);
	});

	it('refuses a request whose vendor build resets keep discarding past the bound, and serves it once a build commits', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-unsettled');
		writePackage(
			path.join(modules, 'busy-lib'),
			'busy-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'busy-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		let now = 0;
		const registry = new DevTransformVendorRegistry({ appConfig: config, now: () => now });
		const url = await registry.resolveVendorUrl('busy-lib');
		const original = BrowserBundleService.prototype.bundle;
		let resets = 0;
		vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async function (
			this: BrowserBundleService,
			options,
		) {
			const result = await original.call(this, options);
			if (resets < 4) {
				resets += 1;
				now += 2_000;
				registry.invalidateAll();
			}
			return result;
		});
		registry.invalidateAll();

		const [response, resolution] = await Promise.all([
			registry.tryHandleVendorRequest(url),
			registry.resolveVendorUrl('busy-lib').then(
				() => 'resolved',
				(error: unknown) => error,
			),
		]);

		expect(response?.status).toBe(409);
		expect(resolution).toBeInstanceOf(VendorGraphUnsettledError);
		expect(await registry.resolveVendorUrl('busy-lib')).toBe(url);
		expect((await registry.tryHandleVendorRequest(url))?.status).toBe(200);
	});

	it('moves to a new graph version when a build changes a file an earlier build held, and only then', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-graph-version');
		writePackage(
			path.join(modules, 'chunked-lib'),
			'chunked-lib',
			{ type: 'module', exports: { '.': './index.js', './hooks': './hooks.js' } },
			{
				'shared.js': "export const context = { marker: 'chunked-shared-code' };\n",
				'index.js': "import { context } from './shared.js';\nexport const providerContext = context;\n",
				'hooks.js': "import { context } from './shared.js';\nexport const hookContext = context;\n",
			},
		);
		writePackage(
			path.join(modules, 'lone-lib'),
			'lone-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'lone-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const importer = path.join(config.absolutePaths.srcDir, 'page.ts');

		await registry.resolveVendorImport('chunked-lib', importer);
		const first = registry.graphVersion;
		await registry.resolveVendorImport('lone-lib', importer);
		const afterAddition = registry.graphVersion;
		await registry.resolveVendorImport('chunked-lib/hooks', importer);

		expect(afterAddition).toBe(first);
		expect(registry.graphVersion).not.toBe(first);
	});

	it('ignores a persisted entries file of another format version', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persisted-version');
		writePackage(
			path.join(modules, 'stale-lib'),
			'stale-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'stale-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.workDir, { recursive: true });
		fs.writeFileSync(
			path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'),
			JSON.stringify({ entries: [{ specifier: 'stale-lib', resolveDir: rootDir, conditions: 'module-first' }] }),
		);
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		await registry.prebuildGraphs();

		expect(bundleEntriesUnder(bundle, rootDir).flat()).not.toContainEqual(expect.stringContaining('stale-lib'));
	});

	it('does not persist an entry that failed on its own', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persist-failed');
		writePackage(
			path.join(modules, 'good-lib'),
			'good-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'good-lib-code';\n" },
		);
		writePackage(
			path.join(modules, 'bad-lib'),
			'bad-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export { missing } from './missing.js';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		await Promise.allSettled([registry.resolveVendorUrl('good-lib'), registry.resolveVendorUrl('bad-lib')]);

		const persisted = fs.readFileSync(path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'), 'utf8');
		expect(persisted).toContain('good-lib');
		expect(persisted).not.toContain('bad-lib');
	});

	it.each([
		['the only entry of its graph', ['bad-lib']],
		['one of entries that all fail alone', ['bad-lib', 'worse-lib']],
	])(
		'keeps persisting an entry that fails as %s, since a failure of the whole graph can be transient',
		async (_case, names) => {
			const { rootDir, modules } = createAppRoot('dev-transform-vendor-persist-failed-alone');
			for (const name of names) {
				writePackage(
					path.join(modules, name),
					name,
					{ type: 'module', module: 'index.js' },
					{ 'index.js': "export { missing } from './missing.js';\n" },
				);
			}
			vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const registry = new DevTransformVendorRegistry({ appConfig: config });

			await Promise.allSettled(names.map((name) => registry.resolveVendorUrl(name)));

			const persisted = fs.readFileSync(
				path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'),
				'utf8',
			);
			for (const name of names) expect(persisted).toContain(name);
		},
	);

	it('keeps the seeded entries persisted when the first build of the graph fails as a whole', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persist-first-failure');
		for (const name of ['first-lib', 'second-lib']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': `export const marker = '${name}-code';\n` },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const previous = new DevTransformVendorRegistry({ appConfig: config });
		await Promise.all(['first-lib', 'second-lib'].map((name) => previous.resolveVendorUrl(name)));
		vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);

		const restarted = new DevTransformVendorRegistry({
			appConfig: config,
			resolveVendorBundlePlugins: async () => {
				throw new Error('transient install failure');
			},
		});
		await restarted.prebuildGraphs();

		const persisted = fs.readFileSync(path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'), 'utf8');
		expect(persisted).toContain('first-lib');
		expect(persisted).toContain('second-lib');
	});

	it('does not seed an entry whose importer directory no longer exists', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persisted-gone');
		writePackage(
			path.join(modules, 'ancestor-lib'),
			'ancestor-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'ancestor-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.workDir, { recursive: true });
		fs.writeFileSync(
			path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'),
			JSON.stringify({
				version: 3,
				entries: [
					{
						specifier: 'ancestor-lib',
						resolveDir: path.join(rootDir, 'packages', 'deleted', 'src'),
						conditions: 'module-first',
					},
				],
			}),
		);
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		await registry.prebuildGraphs();

		expect(bundleEntriesUnder(bundle, rootDir).flat()).not.toContainEqual(expect.stringContaining('ancestor-lib'));
	});

	function writePackage(dir: string, name: string, manifest: Record<string, unknown>, files: Record<string, string>) {
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...manifest }));
		for (const [file, contents] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), contents);
	}

	function createAppRoot(prefix: string) {
		const rootDir = createTempRoot(prefix);
		fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
		return { rootDir, modules: path.join(rootDir, 'node_modules') };
	}

	it('loads a module shared by a package root and its subpath from one vendor file', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-identity');
		writePackage(
			path.join(modules, 'identity-lib'),
			'identity-lib',
			{ type: 'module', exports: { '.': './index.js', './hooks': './hooks.js' } },
			{
				'shared.js': "export const context = { marker: 'identity-shared-code' };\n",
				'index.js': "import { context } from './shared.js';\nexport const providerContext = context;\n",
				'hooks.js': "import { context } from './shared.js';\nexport const hookContext = context;\n",
			},
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		const urls = await Promise.all([
			registry.resolveVendorUrl('identity-lib'),
			registry.resolveVendorUrl('identity-lib/hooks'),
		]);

		const files = await readVendorGraph(registry, urls);
		expect([...files.values()].filter((code) => code.includes('identity-shared-code'))).toHaveLength(1);
		const [root, hooks] = (await importVendorGraph(registry, urls)) as [
			{ providerContext: unknown },
			{ hookContext: unknown },
		];
		expect(root.providerContext).toBe(hooks.hookContext);
	});

	it('warns about CSS a package imports only when the browser asks for it and no page delivers it', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-css');
		for (const name of ['delivered-kit', 'lost-kit', 'unused-kit']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', main: 'index.js' },
				{ 'index.js': `import './kit.css';\nexport const name = '${name}';\n`, 'kit.css': '' },
			);
		}
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const [delivered, lost] = await Promise.all(
			['delivered-kit', 'lost-kit', 'unused-kit'].map((name) => registry.resolveVendorUrl(name)),
		);
		const page = path.join(path.fromNative(fs.realpathSync(rootDir)), 'page.ts');
		discoverComponentImports(
			parseModuleSource(page, "import { name } from 'delivered-kit';\nconsole.log(name);").program,
			page,
			rootDir,
		);

		expect(warn).not.toHaveBeenCalled();
		await registry.tryHandleVendorRequest(delivered!);
		expect(warn).not.toHaveBeenCalled();
		await registry.tryHandleVendorRequest(lost!);
		await registry.tryHandleVendorRequest(lost!);

		expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
			expect.stringContaining('lost-kit/index.js: "./kit.css" never reaches a Page'),
		]);
	});

	it('asks again what an installed package reaches once an install invalidates it', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-reach');
		const kit = path.join(modules, 'kit');
		writePackage(kit, 'kit', { type: 'module', main: 'index.js' }, { 'index.js': 'export const kit = 1;\n' });
		const reaches = getBuildReach(['node'], ['.css']).reaches;
		const file = path.join(path.fromNative(fs.realpathSync(kit)), 'index.js');
		const registry = new DevTransformVendorRegistry({
			appConfig: await finalizeEcoPagesConfig({ rootDir, integrations: [] }),
		});
		expect(reaches(file)).toBe(false);
		fs.writeFileSync(file, "import './kit.css';\nexport const kit = 2;\n");
		fs.writeFileSync(path.join(kit, 'kit.css'), '');

		registry.invalidateAll();

		expect(reaches(file)).toBe(true);
	});

	it('evaluates a CommonJS module required by two packages once', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-require');
		writePackage(
			path.join(modules, 'cjs-dep'),
			'cjs-dep',
			{ main: 'index.js' },
			{
				'index.js': "module.exports = { marker: 'cjs-dep-code' };\n",
			},
		);
		for (const name of ['cjs-a', 'cjs-b']) {
			writePackage(
				path.join(modules, name),
				name,
				{ main: 'index.js' },
				{ 'index.js': "module.exports = { dep: require('cjs-dep') };\n" },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const urls = await Promise.all([registry.resolveVendorUrl('cjs-a'), registry.resolveVendorUrl('cjs-b')]);

		const files = await readVendorGraph(registry, urls);
		expect([...files.values()].filter((code) => code.includes('cjs-dep-code'))).toHaveLength(1);
		const [a, b] = (await importVendorGraph(registry, urls)) as { default: { dep: unknown } }[];
		expect(a.default.dep).toBe(b.default.dep);
	});

	it('reports whether the module of a vendor entry is CommonJS', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-format');
		writePackage(
			path.join(modules, 'cjs-lib'),
			'cjs-lib',
			{ main: 'index.js' },
			{ 'index.js': 'exports.answer = 42;\n' },
		);
		writePackage(
			path.join(modules, 'esm-lib'),
			'esm-lib',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': 'export const answer = 42;\n' },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		const [cjs, esm] = await Promise.all([
			registry.resolveVendorImport('cjs-lib', path.join(config.absolutePaths.srcDir, 'page.js')),
			registry.resolveVendorImport('esm-lib', path.join(config.absolutePaths.srcDir, 'page.js')),
		]);

		expect(cjs.commonJs).toBe(true);
		expect(esm.commonJs).toBe(false);
		const [cjsModule] = (await importVendorGraph(registry, [cjs.url])) as Record<string, unknown>[];
		expect(cjsModule.default).toEqual({ answer: 42 });
		expect(cjsModule).not.toHaveProperty('answer');
	});

	it('keeps a served CommonJS entry unchanged when a later package needs another runtime helper', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-runtime-pin');
		writePackage(
			path.join(modules, 'cjs-lib'),
			'cjs-lib',
			{ main: 'index.js' },
			{ 'index.js': 'exports.answer = 42;\n' },
		);
		writePackage(
			path.join(modules, 'namespace-lib'),
			'namespace-lib',
			{ type: 'module', exports: './index.js' },
			{
				'index.js': "import * as parts from './parts.js';\nexport const names = () => Object.keys(parts);\n",
				'parts.js': 'export const a = 1;\nexport const b = 2;\n',
			},
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const onVendorGraphChange = vi.fn();
		const registry = new DevTransformVendorRegistry({ appConfig: config, onVendorGraphChange });
		const cjsUrl = await registry.resolveVendorUrl('cjs-lib');
		const served = await readVendorGraph(registry, [cjsUrl]);

		await registry.resolveVendorUrl('namespace-lib');

		expect(await readVendorGraph(registry, [cjsUrl])).toEqual(served);
		expect(onVendorGraphChange).not.toHaveBeenCalled();
	});

	it('keeps a served CommonJS entry unchanged when a later package imports it', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-cjs-importer');
		writePackage(
			path.join(modules, 'cjs-lib'),
			'cjs-lib',
			{ main: 'index.js' },
			{ 'index.js': 'exports.answer = 42;\n' },
		);
		writePackage(
			path.join(modules, 'cjs-importer'),
			'cjs-importer',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': "import cjs from 'cjs-lib';\nexport const answer = cjs.answer;\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const onVendorGraphChange = vi.fn();
		const registry = new DevTransformVendorRegistry({ appConfig: config, onVendorGraphChange });
		const cjsUrl = await registry.resolveVendorUrl('cjs-lib');
		const served = await readVendorGraph(registry, [cjsUrl]);

		const importerUrl = await registry.resolveVendorUrl('cjs-importer');

		expect(await readVendorGraph(registry, [cjsUrl])).toEqual(served);
		expect(onVendorGraphChange).not.toHaveBeenCalled();
		const [importer] = (await importVendorGraph(registry, [importerUrl])) as { answer: number }[];
		expect(importer?.answer).toBe(42);
	});

	it('reports a change to a file an earlier build held, across a build that kept it', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-served-carry');
		writePackage(
			path.join(modules, 'shared-dep'),
			'shared-dep',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': "export const shared = 'shared-dep';\n" },
		);
		for (const name of ['lib-a', 'lib-c']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', exports: './index.js' },
				{ 'index.js': `import { shared } from 'shared-dep';\nexport const name = '${name}' + shared;\n` },
			);
		}
		writePackage(
			path.join(modules, 'lib-b'),
			'lib-b',
			{ type: 'module', exports: './index.js' },
			{ 'index.js': "export const name = 'lib-b';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const onVendorGraphChange = vi.fn();
		const registry = new DevTransformVendorRegistry({ appConfig: config, onVendorGraphChange });
		await readVendorGraph(registry, [await registry.resolveVendorUrl('lib-a')]);
		await registry.resolveVendorUrl('lib-b');
		expect(onVendorGraphChange).not.toHaveBeenCalled();

		await registry.resolveVendorUrl('lib-c');

		expect(onVendorGraphChange).toHaveBeenCalledTimes(1);
	});

	it('names the graph version on the chunks a vendor file imports, refuses a chunk of another version and serves a revalidation from the same bytes', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-chunk-version');
		writePackage(
			path.join(modules, 'shared-core'),
			'shared-core',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const registry = new Map(); export const marker = 'shared-core-code';\n" },
		);
		for (const name of ['plugin-a', 'plugin-b']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': "export { registry } from 'shared-core';\n" },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const [pluginA] = await Promise.all(
			['plugin-a', 'plugin-b'].map((specifier) => registry.resolveVendorUrl(specifier)),
		);
		const version = registry.graphVersion;

		const entry = await registry.tryHandleVendorRequest(pluginA!, null, version);
		const chunkImport = /from\s*["'](\.\/[^"']+\.js)\?g=([^"']+)["']/u.exec((await entry?.text()) ?? '');
		expect(chunkImport?.[2]).toBe(version);
		const chunkUrl = path.join(path.dirname(pluginA!), chunkImport![1]!);

		expect((await registry.tryHandleVendorRequest(chunkUrl, null, version))?.status).toBe(200);
		expect((await registry.tryHandleVendorRequest(chunkUrl, null, 'earlier.0'))?.status).toBe(409);
		const etag = (await registry.tryHandleVendorRequest(pluginA!, null, version))?.headers.get('ETag');
		expect((await registry.tryHandleVendorRequest(pluginA!, etag, version))?.status).toBe(304);
	});

	it('loads a package that two packages import as one module', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-shared');
		writePackage(
			path.join(modules, 'shared-core'),
			'shared-core',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const registry = new Map(); export const marker = 'shared-core-code';\n" },
		);
		for (const name of ['plugin-a', 'plugin-b']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': "export { registry } from 'shared-core';\n" },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const urls = await Promise.all(
			['plugin-a', 'plugin-b', 'shared-core'].map((specifier) => registry.resolveVendorUrl(specifier)),
		);

		const files = await readVendorGraph(registry, urls);
		expect([...files.values()].filter((code) => code.includes('shared-core-code'))).toHaveLength(1);
		const [pluginA, pluginB, sharedCore] = (await importVendorGraph(registry, urls)) as { registry: unknown }[];
		expect(pluginA.registry).toBe(sharedCore.registry);
		expect(pluginB.registry).toBe(sharedCore.registry);
	});

	it('reports a vendor graph change when a rebuild changes a file of the previous build, whether or not a browser loaded it', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-graph-change');
		writePackage(
			path.join(modules, 'shared-core'),
			'shared-core',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'shared-core-code';\n" },
		);
		for (const name of ['plugin-a', 'plugin-b']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': `export { marker } from 'shared-core';\nexport const name = '${name}';\n` },
			);
		}
		writePackage(
			path.join(modules, 'standalone'),
			'standalone',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': 'export const standalone = true;\n' },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const onVendorGraphChange = vi.fn();
		const registry = new DevTransformVendorRegistry({ appConfig: config, onVendorGraphChange });

		await registry.resolveVendorUrl('plugin-a');
		await registry.resolveVendorUrl('standalone');
		expect(onVendorGraphChange).not.toHaveBeenCalled();

		await registry.resolveVendorUrl('plugin-b');
		expect(onVendorGraphChange).toHaveBeenCalledTimes(1);
	});

	it('does not report a vendor graph change when a rebuild keeps every file of the previous build', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-graph-unchanged');
		for (const name of ['first-lib', 'second-lib']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': `export const marker = '${name}-code';\n` },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const onVendorGraphChange = vi.fn();
		const registry = new DevTransformVendorRegistry({ appConfig: config, onVendorGraphChange });

		await readVendorGraph(registry, [await registry.resolveVendorUrl('first-lib')]);
		await registry.resolveVendorUrl('second-lib');
		expect(onVendorGraphChange).not.toHaveBeenCalled();
	});

	it('builds the other entries when one entry fails', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-failure');
		writePackage(
			path.join(modules, 'good-lib'),
			'good-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'good-lib-code';\n" },
		);
		writePackage(
			path.join(modules, 'bad-lib'),
			'bad-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export { missing } from './missing.js';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		const [good, bad] = await Promise.allSettled([
			registry.resolveVendorUrl('good-lib'),
			registry.resolveVendorUrl('bad-lib'),
		]);

		assert.ok(good.status === 'fulfilled');
		expect([...(await readVendorGraph(registry, [good.value])).values()].join('\n')).toContain('good-lib-code');
		assert.ok(bad.status === 'rejected');
		expect(String(bad.reason)).toContain('Vendor prebundle failed for bad-lib');
		const badEntry = resolveBarePackageBrowserEntry(rootDir, 'bad-lib');
		assert.ok(badEntry);
		const badResponse = await registry.tryHandleVendorRequest(
			`/assets/vendors/bad-lib.${contentHash(badEntry.path, 8)}.js`,
		);
		expect(badResponse?.status).toBe(500);
		expect(await badResponse?.text()).toContain('Vendor prebundle failed for bad-lib');
	});

	it('builds an entry that failed alone again once its cause is fixed and the cooldown has passed', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-isolated-retry');
		writePackage(
			path.join(modules, 'good-lib'),
			'good-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'good-lib-code';\n" },
		);
		const badDir = path.join(modules, 'bad-lib');
		writePackage(
			badDir,
			'bad-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export { value } from './missing.js';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		let now = 1_000_000;
		const registry = new DevTransformVendorRegistry({ appConfig: config, now: () => now });
		const [good, bad] = await Promise.allSettled([
			registry.resolveVendorUrl('good-lib'),
			registry.resolveVendorUrl('bad-lib'),
		]);
		assert.ok(good.status === 'fulfilled' && bad.status === 'rejected');

		fs.writeFileSync(path.join(badDir, 'missing.js'), "export const value = 'bad-lib-fixed';\n");
		await expect(registry.resolveVendorUrl('bad-lib')).rejects.toThrow(/Vendor prebundle failed for bad-lib/);
		now += 2_000;
		const fixed = await registry.resolveVendorUrl('bad-lib');

		expect([...(await readVendorGraph(registry, [fixed])).values()].join('\n')).toContain('bad-lib-fixed');
		expect([...(await readVendorGraph(registry, [good.value])).values()].join('\n')).toContain('good-lib-code');
	});

	it.each([
		{ failure: 'every build fails', failResolver: false },
		{ failure: 'the plugin resolver throws', failResolver: true },
	])('keeps serving the last good output when a rebuild fails as a whole ($failure)', async ({ failResolver }) => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-transient');
		for (const name of ['built-lib', 'new-lib']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': `export const marker = '${name}-code';\n` },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		let failing = false;
		const registry = new DevTransformVendorRegistry({
			appConfig: config,
			resolveVendorBundlePlugins: async () => {
				if (failing && failResolver) throw new Error('transient resolver failure');
				return [];
			},
		});
		const builtUrl = await registry.resolveVendorUrl('built-lib');
		await readVendorGraph(registry, [builtUrl]);

		failing = true;
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		if (!failResolver) {
			bundle.mockResolvedValue({ success: false, logs: [{ message: 'transient install failure' }] });
		}
		await expect(registry.resolveVendorUrl('new-lib')).rejects.toThrow(/transient/);
		bundle.mockRestore();
		failing = false;

		expect([...(await readVendorGraph(registry, [builtUrl])).values()].join('\n')).toContain('built-lib-code');
		const entriesFile = path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json');
		/** The graph failed as a whole, which can be transient, so the new entry stays in the next start's seed. */
		expect(fs.readFileSync(entriesFile, 'utf8')).toContain('built-lib');
		expect(fs.readFileSync(entriesFile, 'utf8')).toContain('new-lib');

		const retries = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		await expect(registry.resolveVendorUrl('new-lib')).rejects.toThrow(/transient/);
		expect(bundleCallsUnder(retries, rootDir)).toBe(0);

		const failedAt = Date.now();
		vi.spyOn(Date, 'now').mockReturnValue(failedAt + 2_000);
		const newUrl = await registry.resolveVendorUrl('new-lib');
		expect([...(await readVendorGraph(registry, [newUrl])).values()].join('\n')).toContain('new-lib-code');
		expect(bundleCallsUnder(retries, rootDir)).toBe(1);
		expect(fs.readFileSync(entriesFile, 'utf8')).toContain('new-lib');
		vi.restoreAllMocks();
	});

	it('serves the chunks of the previous build until the rebuild after an invalidation commits', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-stale-chunk');
		writePackage(
			path.join(modules, 'chunked-lib'),
			'chunked-lib',
			{ type: 'module', exports: { '.': './index.js', './hooks': './hooks.js' } },
			{
				'shared.js': "export const context = { marker: 'chunked-shared-code' };\n",
				'index.js': "import { context } from './shared.js';\nexport const providerContext = context;\n",
				'hooks.js': "import { context } from './shared.js';\nexport const hookContext = context;\n",
			},
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const urls = await Promise.all([
			registry.resolveVendorUrl('chunked-lib'),
			registry.resolveVendorUrl('chunked-lib/hooks'),
		]);
		const chunkUrl = [...(await readVendorGraph(registry, urls)).keys()].find((url) => !urls.includes(url));
		assert.ok(chunkUrl, 'expected a shared chunk');

		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		registry.invalidateAll();
		const chunk = await registry.tryHandleVendorRequest(chunkUrl);

		expect(chunk?.status).toBe(200);
		expect(await chunk?.text()).toContain('chunked-shared-code');
		expect(bundleCallsUnder(bundle, rootDir)).toBe(0);
		bundle.mockRestore();
	});

	it('builds the entries a previous dev process discovered on the first request', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persisted');
		for (const name of ['first-lib', 'second-lib']) {
			writePackage(
				path.join(modules, name),
				name,
				{ type: 'module', module: 'index.js' },
				{ 'index.js': `export const marker = '${name}-code';\n` },
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const previous = new DevTransformVendorRegistry({ appConfig: config });
		const secondUrl = await previous.resolveVendorUrl('second-lib');
		await previous.resolveVendorUrl('first-lib');
		const entriesFile = path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json');
		const persisted = fs.readFileSync(entriesFile, 'utf8');
		expect(persisted).toContain('first-lib');
		expect(persisted).toContain('second-lib');
		expect(persisted).not.toMatch(/(?:first|second)-lib-code/u);

		fs.writeFileSync(
			path.join(modules, 'second-lib', 'index.js'),
			"export const marker = 'second-lib-restarted';\n",
		);
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		const restarted = new DevTransformVendorRegistry({ appConfig: config });
		await restarted.resolveVendorUrl('first-lib');

		const response = await restarted.tryHandleVendorRequest(secondUrl);
		assert.ok(response);
		expect(await response.text()).toContain('second-lib-restarted');
		const builds = bundleEntriesUnder(bundle, rootDir);
		expect(builds).toHaveLength(1);
		expect(builds[0]).toHaveLength(2);
	});

	it('builds a persisted entry from the directory its importer resolved it from', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persisted-importer');
		const hostDir = path.join(rootDir, 'packages', 'host');
		writePackage(
			path.join(hostDir, 'node_modules', 'host-only-lib'),
			'host-only-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'host-only-code';\n" },
		);
		writePackage(
			path.join(modules, 'app-lib'),
			'app-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'app-lib-code';\n" },
		);
		fs.mkdirSync(path.join(hostDir, 'src'), { recursive: true });
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const previous = new DevTransformVendorRegistry({ appConfig: config });
		const hostUrl = await previous.resolveVendorUrl('host-only-lib', path.join(hostDir, 'src', 'hydrate.js'));

		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		const restarted = new DevTransformVendorRegistry({ appConfig: config });
		await restarted.resolveVendorUrl('app-lib');

		expect(await (await restarted.tryHandleVendorRequest(hostUrl))?.text()).toContain('host-only-code');
		expect(bundleEntriesUnder(bundle, rootDir)).toEqual([
			[expect.stringContaining('host-only-lib'), expect.stringContaining('app-lib')],
		]);
	});

	it('keeps two installed versions on their own URLs after an invalidation', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-invalidate-versions');
		const hostDir = path.join(rootDir, 'packages', 'host');
		writePackage(
			path.join(modules, 'dup-lib'),
			'dup-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'dup-one';\n" },
		);
		writePackage(
			path.join(hostDir, 'node_modules', 'dup-lib'),
			'dup-lib',
			{ type: 'module', module: 'index.js', version: '2.0.0' },
			{ 'index.js': "export const marker = 'dup-two';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const urls = await Promise.all([
			registry.resolveVendorUrl('dup-lib', path.join(config.absolutePaths.srcDir, 'page.js')),
			registry.resolveVendorUrl('dup-lib', path.join(hostDir, 'src', 'hydrate.js')),
		]);

		registry.invalidateAll();

		const [appLib, hostLib] = (await importVendorGraph(registry, urls)) as { marker: string }[];
		expect([appLib.marker, hostLib.marker]).toEqual(['dup-one', 'dup-two']);
	});

	it('ignores a seed file written without resolve directories', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persisted-legacy');
		writePackage(
			path.join(modules, 'kept-lib'),
			'kept-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'kept-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.workDir, { recursive: true });
		fs.writeFileSync(
			path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'),
			JSON.stringify({ entries: [{ specifier: 'kept-lib', conditions: 'module-first' }] }),
		);
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		const url = await registry.resolveVendorUrl('kept-lib');

		expect([...(await readVendorGraph(registry, [url])).values()].join('\n')).toContain('kept-lib-code');
		expect(bundleCallsUnder(bundle, rootDir)).toBe(1);
	});

	it.each(['@ecopages/core', '@ecopages/duplicate-lib'])(
		'refuses a second installed copy of %s and names both roots',
		async (name) => {
			const { rootDir, modules } = createAppRoot('dev-transform-vendor-duplicate-ecopages');
			const hostDir = path.join(rootDir, 'packages', 'host');
			const first =
				name === '@ecopages/core' ? path.join(repoRoot, 'packages', 'core') : path.join(modules, name);
			const second = path.join(hostDir, 'node_modules', name);
			if (name !== '@ecopages/core') {
				writePackage(first, name, { exports: './index.js' }, { 'index.js': 'export const copy = 1;' });
			}
			writePackage(second, name, { exports: './index.js' }, { 'index.js': 'export const copy = 2;' });
			const importer = path.join(hostDir, 'importer.js');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const registry = new DevTransformVendorRegistry({ appConfig: config });
			const firstUrl = await registry.resolveVendorUrl(name, path.join(first, 'package.json'));
			const secondRoot = path.fromNative(fs.realpathSync(second));

			await expect(registry.resolveVendorUrl(name, importer)).rejects.toThrow(
				expect.objectContaining({
					message: expect.stringContaining(first),
				}),
			);
			const secondUrl = firstUrl.replace(
				/\.[0-9a-f]+\.js$/u,
				`.${contentHash(path.join(secondRoot, 'index.js'), 8)}.js`,
			);
			const failure = await registry.tryHandleVendorRequest(secondUrl);
			expect(failure?.status).toBe(500);
			expect(await failure?.text()).toContain(secondRoot);
			expect((await registry.tryHandleVendorRequest(firstUrl))?.status).toBe(200);
		},
	);

	it('rejects a conflicting transitive package copy and builds the other entry', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-transitive-duplicate');
		const name = '@ecopages/transitive-lib';
		const first = path.join(modules, name);
		const second = path.join(modules, 'second-entry', 'node_modules', name);
		for (const [index, root] of [first, second].entries()) {
			writePackage(
				root,
				name,
				{ type: 'module', exports: './index.js' },
				{
					'index.js': `export const copy = ${index + 1};`,
				},
			);
		}
		for (const entry of ['first-entry', 'second-entry']) {
			writePackage(
				path.join(modules, entry),
				entry,
				{ type: 'module', exports: './index.js' },
				{
					'index.js': `export { copy } from '${name}';`,
				},
			);
		}
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const firstUrl = registry.resolveVendorUrl('first-entry');
		const error = await registry.resolveVendorUrl('second-entry').catch((error: unknown) => error);

		expect(error).toBeInstanceOf(Error);
		expect(String(error)).toContain(path.fromNative(fs.realpathSync(first)));
		expect(String(error)).toContain(path.fromNative(fs.realpathSync(second)));
		expect((await registry.tryHandleVendorRequest(await firstUrl))?.status).toBe(200);
	});

	it('warns once when a non-Ecopages package resolves to two installed copies, naming each copy and its importers', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-duplicate-copies');
		const hostDir = path.join(rootDir, 'packages', 'host');
		for (const [dir, version] of [
			[path.join(modules, 'dup-lib'), '1.0.0'],
			[path.join(hostDir, 'node_modules', 'dup-lib'), '2.0.0'],
		] as const) {
			writePackage(
				dir,
				'dup-lib',
				{ type: 'module', exports: { '.': './index.js', './extra': './extra.js' }, version },
				{ 'index.js': `export const version = '${version}';\n`, 'extra.js': 'export const extra = true;\n' },
			);
		}
		for (const dir of [path.join(rootDir, 'src'), path.join(hostDir, 'src')])
			fs.mkdirSync(dir, { recursive: true });
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const warn = vi.spyOn(appLogger, 'warn');
		const pageModule = path.join(config.absolutePaths.srcDir, 'page.js');

		await registry.resolveVendorUrl('dup-lib', pageModule);
		await registry.resolveVendorUrl('dup-lib/extra', pageModule);
		expect(warn).not.toHaveBeenCalled();
		await registry.resolveVendorUrl('dup-lib', path.join(hostDir, 'src', 'hydrate.js'));
		await registry.resolveVendorUrl('dup-lib/extra', path.join(hostDir, 'src', 'hydrate.js'));

		expect(warn).toHaveBeenCalledTimes(1);
		const message = String(warn.mock.calls[0]?.[0]);
		expect(message).toContain('Package "dup-lib" resolves to 2 installed copies');
		expect(message).toContain(path.fromNative(fs.realpathSync(path.join(modules, 'dup-lib'))));
		expect(message).toContain(path.fromNative(fs.realpathSync(path.join(hostDir, 'node_modules', 'dup-lib'))));
		expect(message).toContain(path.join(path.fromNative(fs.realpathSync(rootDir)), 'src'));
		expect(message).toContain(path.join(path.fromNative(fs.realpathSync(rootDir)), 'packages', 'host', 'src'));
	});

	it('forgets a file named by a path that an upgrade removed', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-upgraded-path');
		const manifest = { type: 'module', exports: './index.js' };
		const old = path.join(modules, '.pnpm', 'kit@2.0.0', 'node_modules', 'kit');
		for (const [dir, name] of [
			[old, 'kit'],
			[path.join(modules, 'other'), 'other'],
		] as const)
			writePackage(dir, name, manifest, { 'index.js': `export const name = '${name}';\n` });
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const pageModule = path.join(config.absolutePaths.srcDir, 'page.js');
		fs.mkdirSync(config.absolutePaths.srcDir, { recursive: true });
		await registry.resolveVendorUrl(path.join(old, 'index.js'), pageModule);
		const otherUrl = await registry.resolveVendorUrl('other', pageModule);

		fs.rmSync(old, { recursive: true });
		registry.invalidateAll();
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');
		await registry.tryHandleVendorRequest(otherUrl);

		expect(bundleEntriesUnder(bundle, rootDir)).toEqual([[expect.stringContaining('/other/index.js')]]);
	});

	it('gives a file of @ecopages/core the URL its name has', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-core-by-path');
		fs.mkdirSync(path.join(modules, '@ecopages'), { recursive: true });
		const core = path.join(modules, '@ecopages', 'core');
		fs.symlinkSync(path.join(repoRoot, 'packages', 'core'), core, 'dir');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const entry = resolveBarePackageBrowserEntry(rootDir, '@ecopages/core')!.path;
		const byPath = path.join(core, path.relative(fs.realpathSync(path.join(repoRoot, 'packages', 'core')), entry));

		const url = await registry.resolveVendorUrl('@ecopages/core');

		expect(await registry.resolveVendorUrl(byPath)).toBe(url);
	});

	it('counts a copy that a module names by its path', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-copy-by-path');
		const hosted = path.join(rootDir, 'packages', 'host', 'node_modules', 'dup-lib');
		const files = { 'index.js': 'export const lib = true;\n' };
		for (const dir of [path.join(modules, 'dup-lib'), hosted])
			writePackage(dir, 'dup-lib', { type: 'module', exports: './index.js' }, files);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const warn = vi.spyOn(appLogger, 'warn');
		const pageModule = path.join(config.absolutePaths.srcDir, 'page.js');

		await registry.resolveVendorUrl('dup-lib', pageModule);
		await registry.resolveVendorUrl(path.join(hosted, 'index.js'), pageModule);

		expect(String(warn.mock.calls[0]?.[0])).toContain('Package "dup-lib" resolves to 2 installed copies');
	});

	it('drops the sources of a deleted importer directory after an invalidation', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-prune-sources');
		const hostDir = path.join(rootDir, 'packages', 'host');
		writePackage(
			path.join(modules, 'kept-lib'),
			'kept-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'kept-lib-code';\n" },
		);
		fs.mkdirSync(path.join(hostDir, 'src'), { recursive: true });
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });
		const url = await registry.resolveVendorUrl('kept-lib');
		await registry.resolveVendorUrl('kept-lib', path.join(hostDir, 'src', 'hydrate.js'));
		const entriesFile = path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json');

		/**
		 * The resolve directories the fixture seeded, without the `@ecopages/core` browser entries the
		 * registry declares for itself.
		 */
		const persistedFixtureDirs = () =>
			(JSON.parse(fs.readFileSync(entriesFile, 'utf8')) as { entries: { resolveDir: string }[] }).entries
				.map((entry) => entry.resolveDir)
				.filter((resolveDir) => resolveDir.startsWith(path.fromNative(fs.realpathSync(rootDir))));

		fs.writeFileSync(path.join(modules, 'kept-lib', 'index.js'), "export const marker = 'kept-lib-rebuilt';\n");
		registry.invalidateAll();
		await registry.tryHandleVendorRequest(url);
		expect(persistedFixtureDirs()).toContain(
			path.join(path.fromNative(fs.realpathSync(rootDir)), 'packages', 'host', 'src'),
		);

		fs.rmSync(hostDir, { recursive: true, force: true });
		fs.writeFileSync(path.join(modules, 'kept-lib', 'index.js'), "export const marker = 'kept-lib-again';\n");
		registry.invalidateAll();
		await registry.tryHandleVendorRequest(url);

		expect(persistedFixtureDirs()).toEqual([path.fromNative(fs.realpathSync(rootDir))]);
	});

	/** Guards existing behaviour: Rolldown resolves an entry's imports from its real path in the store. */
	it("bundles an entry's own dependency from the entry's installed location", async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-entry-deps');
		const store = path.join(modules, '.pnpm', 'outer-lib@1.0.0', 'node_modules');
		writePackage(
			path.join(store, 'outer-lib'),
			'outer-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export { marker } from 'inner-lib';\n" },
		);
		writePackage(
			path.join(store, 'inner-lib'),
			'inner-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'inner-lib-code';\n" },
		);
		fs.symlinkSync(path.join(store, 'outer-lib'), path.join(modules, 'outer-lib'), 'dir');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		const url = await registry.resolveVendorUrl('outer-lib');

		const [outer] = (await importVendorGraph(registry, [url])) as { marker: string }[];
		expect(outer.marker).toBe('inner-lib-code');
	});

	it('skips a persisted entry that no longer resolves', async () => {
		const { rootDir, modules } = createAppRoot('dev-transform-vendor-persisted-missing');
		writePackage(
			path.join(modules, 'kept-lib'),
			'kept-lib',
			{ type: 'module', module: 'index.js' },
			{ 'index.js': "export const marker = 'kept-lib-code';\n" },
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		fs.mkdirSync(config.absolutePaths.workDir, { recursive: true });
		fs.writeFileSync(
			path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json'),
			JSON.stringify({
				version: 3,
				entries: [
					{ specifier: 'removed-lib', resolveDir: rootDir, conditions: 'module-first' },
					{ specifier: 'kept-lib', resolveDir: rootDir, conditions: 'module-first' },
				],
			}),
		);
		const registry = new DevTransformVendorRegistry({ appConfig: config });

		const url = await registry.resolveVendorUrl('kept-lib');
		expect([...(await readVendorGraph(registry, [url])).values()].join('\n')).toContain('kept-lib-code');
	});
});
