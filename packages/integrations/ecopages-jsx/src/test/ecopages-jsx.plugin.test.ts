import { path } from '@ecopages/file-system/path';
import assert from 'node:assert/strict';
import { compile } from '@mdx-js/mdx';
import { onTestFinished, test, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import type { EcoBuildOnLoadArgs, EcoBuildOnLoadResult, EcoBuildPlugin } from '@ecopages/core/integration/build';
import remarkGfm from 'remark-gfm';
import { VFile, type Compatible as VFileCompatible } from 'vfile';
import { EcopagesJsxPlugin, ecopagesJsxPlugin } from '../ecopages-jsx.plugin.ts';
import { EcopagesJsxRenderer } from '../ecopages-jsx-renderer.ts';
import { resolveMdxCompilerOptions } from '../ecopages-jsx-mdx-loader.ts';
import { RADIANT_INSTALL_HYDRATOR_FILEPATH } from '../resolve-radiant-install-hydrator.ts';
import { invalidateRadiantRegisteredScriptSsrRegistration } from '../radiant-registered-script-ssr-invalidation.ts';
import type { EcoComponent, EcoPageFile } from '@ecopages/core';
import type { IHmrManager, IntegrationRuntimeContext } from '@ecopages/core/integration';
import { requireAppRuntime } from '@ecopages/core/integration';
import {
	CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES,
	type CustomElementScriptPreloadScopeState,
} from '@ecopages/core/integration';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { createTestAppConfig, setupTestIntegration } from '@ecopages/testing';

const lightDomGlobalKeys = [
	'CSS',
	'CustomEvent',
	'Document',
	'Element',
	'Event',
	'HTMLScriptElement',
	'HTMLElement',
	'Node',
	'document',
	'customElements',
	'requestAnimationFrame',
	'cancelAnimationFrame',
	'window',
] as const;

async function withClearedLightDomGlobals<T>(run: () => Promise<T>): Promise<T> {
	const descriptors = new Map<(typeof lightDomGlobalKeys)[number], PropertyDescriptor | undefined>();

	for (const key of lightDomGlobalKeys) {
		descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Reflect.deleteProperty(globalThis, key);
	}

	try {
		return await run();
	} finally {
		for (const key of lightDomGlobalKeys) {
			Reflect.deleteProperty(globalThis, key);
			const descriptor = descriptors.get(key);

			if (descriptor) {
				Object.defineProperty(globalThis, key, descriptor);
			}
		}
	}
}

function createHmrManagerStub(): IHmrManager {
	return {
		registerStrategy: vi.fn(),
		onScriptEntrypointChanged: vi.fn(),
		registerEntrypoint: vi.fn(),
		registerDevTransformContributor: vi.fn(),
		registerScriptEntrypoint: vi.fn(),
		setEnabled: vi.fn(),
		stop: vi.fn(),
		isEnabled: vi.fn(() => true),
		broadcast: vi.fn(),
		getWatchedFiles: vi.fn(() => new Map()),
		getRegisteredEntrypoints: vi.fn(() => new Map()),
		injectDevClientRuntimes: vi.fn(async (response: Response) => response),
		serveDevDocument: vi.fn(async (_request: Request, response: Response) => response),
		getLatestChange: vi.fn(() => 0),
		getDevToolbarContribution: vi.fn(),
		getDefaultContext: vi.fn(() => ({
			getWatchedFiles: () => new Map(),
			getRegisteredEntrypoints: () => new Map(),
			getSrcDir: () => '/test/project/src',
			isPageFile: () => false,
			isLayoutFile: () => false,
			getEntrypointDependencyGraph: () => ({
				supportsSelectiveInvalidation: () => false,
				getDependencyEntrypoints: () => new Set(),
				setEntrypointDependencies: () => {},
				clearEntrypointDependencies: () => {},
				reset: () => {},
			}),
			importServerModule: vi.fn(async () => ({})),
		})),
	} as unknown as IHmrManager;
}

class ExposedEcopagesJsxPlugin extends EcopagesJsxPlugin {
	get bootstrapDependencies() {
		return this.integrationDependencies;
	}
}

/** Compiles one MDX file through the loader plugin, as the bundler would load it. */
async function loadMdx(plugin: EcoBuildPlugin, filePath: string): Promise<string> {
	let load:
		| ((args: EcoBuildOnLoadArgs) => Promise<EcoBuildOnLoadResult | undefined> | EcoBuildOnLoadResult | undefined)
		| undefined;
	await plugin.setup({
		onLoad(_options, callback) {
			load = callback;
		},
		onResolve() {},
		module() {},
		transform() {},
		onEnd() {},
		addWatchFile() {},
		exposeImport: async () => {},
		resolve: async () => undefined,
	});
	if (!load) throw new Error('Expected the MDX loader plugin to register an onLoad callback.');
	const result = await load({ path: filePath });
	return String(result?.contents ?? '');
}

function getMdxLoaderFilter(plugin: EcoBuildPlugin): RegExp {
	let capturedFilter: RegExp | undefined;

	plugin.setup({
		onLoad(options) {
			capturedFilter = options.filter;
		},
		onResolve() {},
		module() {},
		transform() {},
		onEnd() {},
		addWatchFile() {},
		exposeImport: async () => {},
		resolve: async () => undefined,
	});

	assert.ok(capturedFilter, 'Expected MDX loader plugin to register an onLoad filter.');
	return capturedFilter;
}

test('EcopagesJsxPlugin gives its MDX loader the app basePath, so a root-relative MDX link lies under it', async () => {
	vi.stubEnv('__ECOPAGES_BASE_PATH__', undefined);
	const rootDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'ecopages-jsx-mdx-base-path-'));
	onTestFinished(() => fileSystem.remove(rootDir));
	const filePath = path.join(rootDir, 'src', 'pages', 'index.mdx');
	fileSystem.ensureDir(path.dirname(filePath));
	fileSystem.write(filePath, '[Guide](/guide)\n');
	const appConfig = await finalizeEcoPagesConfig({ rootDir, basePath: '/handbook' });
	const mdxLoaderPlugin = ecopagesJsxPlugin({ radiant: false, mdx: {} }).plugins(appConfig)[0];
	assert.ok(mdxLoaderPlugin, 'Expected Ecopages JSX plugin to expose the MDX loader plugin.');

	assert.match(await loadMdx(mdxLoaderPlugin, filePath), /"\/handbook\/guide\/"/u);
});

test('EcopagesJsxPlugin matches custom multi-dot MDX extensions exactly', async () => {
	const plugin = ecopagesJsxPlugin({
		radiant: false,
		mdx: {
			extensions: ['.story.mdx'],
		},
	});

	const appConfig = await createTestAppConfig({ rootDir: '/tmp/project', integrations: [] });
	const mdxLoaderPlugin = plugin.plugins(appConfig)[0];
	assert.ok(mdxLoaderPlugin, 'Expected Ecopages JSX plugin to expose the MDX loader plugin.');

	const filter = getMdxLoaderFilter(mdxLoaderPlugin);

	assert.equal(filter.test('/tmp/src/pages/component.story.mdx'), true);
	assert.equal(filter.test('/tmp/src/pages/component.story.mdx?import'), true);
	assert.equal(filter.test('/tmp/src/pages/componentXstory.mdx'), false);
	assert.equal(filter.test('/tmp/src/pages/component-story-mdx'), false);
});

test('EcopagesJsxPlugin supports direct construction with MDX public options', () => {
	const plugin = new EcopagesJsxPlugin({
		extensions: ['.eco.tsx'],
		mdx: {
			extensions: ['.guide.mdx'],
		},
	});

	assert.deepEqual(plugin.extensions, ['.eco.tsx', '.guide.mdx']);
});

test('EcopagesJsxPlugin declares a head hydrator for documents with server-rendered Radiant hosts', () => {
	const plugin = new ExposedEcopagesJsxPlugin();
	const dependency = plugin.bootstrapDependencies.find(
		(asset) => 'importPath' in asset && asset.importPath === RADIANT_INSTALL_HYDRATOR_FILEPATH,
	);

	assert.deepEqual(dependency, {
		kind: 'script',
		source: 'node-module',
		position: 'head',
		requiredElementAttribute: 'data-radiant-ssr',
		importPath: RADIANT_INSTALL_HYDRATOR_FILEPATH,
		bundle: true,
		attributes: {
			type: 'module',
			'data-eco-script-id': 'ecopages-jsx-radiant-hydrator',
		},
	});
});

test('EcopagesJsxPlugin skips the explicit Radiant hydrator bootstrap when Radiant SSR is disabled', () => {
	const plugin = new ExposedEcopagesJsxPlugin({ radiant: false });
	const dependency = plugin.bootstrapDependencies.find(
		(asset) => 'importPath' in asset && asset.importPath === RADIANT_INSTALL_HYDRATOR_FILEPATH,
	);

	assert.equal(dependency, undefined);
});

test('EcopagesJsxPlugin enables page dependency bundling', () => {
	assert.equal(new EcopagesJsxPlugin({ radiant: false }).bundlesPageDependencies, true);
});

test('declares Radiant server DOM as a complete surface so element modules can load during production emit', async () => {
	await withClearedLightDomGlobals(async () => {
		const plugin = new EcopagesJsxPlugin();

		assert.equal(plugin.serverDom?.kind, 'complete');
		await plugin.serverDom?.install();

		assert.equal(typeof globalThis.HTMLElement, 'function');
		class EmitProbe extends HTMLElement {}
		assert.equal(typeof EmitProbe, 'function');
	});
});

test('setup leaves light-DOM unset when Radiant SSR is disabled', async () => {
	await withClearedLightDomGlobals(async () => {
		const plugin = new EcopagesJsxPlugin({ radiant: false });
		const appConfig = await createTestAppConfig({
			rootDir: '/tmp/ecopages-jsx-setup-shim-disabled',
			integrations: [],
		});
		await setupTestIntegration(plugin, appConfig);

		assert.equal(typeof globalThis.HTMLElement, 'undefined');
	});
});

test('EcopagesJsxPlugin registers Radiant SSR invalidation when Radiant is enabled', async () => {
	const plugin = new EcopagesJsxPlugin();
	const appConfig = await createTestAppConfig({
		rootDir: '/tmp/ecopages-jsx-radiant-enabled',
		integrations: [plugin],
	});
	await setupTestIntegration(plugin, appConfig);
	const hmrManager = createHmrManagerStub();
	const preloadScopes = requireAppRuntime(appConfig).customElementSsrPreloadScopes;
	const runtime = requireAppRuntime(appConfig);
	const scopeState: CustomElementScriptPreloadScopeState = {
		preloadedScripts: new Set(['src/widget.js']),
		preloadFailedScripts: new Set(),
		inFlightImports: new Map(),
	};
	preloadScopes.set(CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES.ecopagesJsx, scopeState);

	runtime.build!.hmr = hmrManager;
	plugin.hmr({ appConfig, runtime });

	assert.equal(vi.mocked(hmrManager.onScriptEntrypointChanged!).mock.calls.length, 1);
	const onScriptChanged = vi.mocked(hmrManager.onScriptEntrypointChanged!).mock.calls[0]?.[0];
	assert.notEqual(onScriptChanged, invalidateRadiantRegisteredScriptSsrRegistration);
	onScriptChanged?.(path.join(appConfig.rootDir, 'src/widget.js'));
	assert.equal(scopeState.preloadedScripts.has('src/widget.js'), false);
});

test('EcopagesJsxPlugin skips Radiant SSR invalidation registration when Radiant is disabled', async () => {
	const appConfig = await createTestAppConfig({ rootDir: '/tmp/ecopages-jsx-radiant-disabled', integrations: [] });
	const plugin = new EcopagesJsxPlugin({ radiant: false });
	await setupTestIntegration(plugin, appConfig);
	const hmrManager = createHmrManagerStub();

	const runtime = requireAppRuntime(appConfig);
	runtime.build!.hmr = hmrManager;
	plugin.hmr({ appConfig, runtime });

	assert.equal(vi.mocked(hmrManager.onScriptEntrypointChanged!).mock.calls.length, 0);
});

test('configured MDX compiler accepts remark-gfm on fenced code content', async () => {
	const compilerOptions = resolveMdxCompilerOptions({ remarkPlugins: [remarkGfm] });

	const compiled = await compile(
		new VFile({
			path: '/virtual/docs/example.mdx',
			value: ['# Example', '', '```ts', 'const value = 1', '```', ''].join('\n'),
		}) as VFileCompatible,
		compilerOptions,
	);

	assert.match(String(compiled.value), /@ecopages\/jsx\/jsx-runtime/);
});

test('EcopagesJsxPlugin declares the MDX loader as a build plugin', async () => {
	const plugin = ecopagesJsxPlugin({
		radiant: false,
		mdx: {},
	});
	const app = await createTestAppConfig({ rootDir: '/tmp/project', integrations: [] });

	assert.equal(plugin.plugins(app)[0]?.name, 'ecopages-jsx-mdx-loader');
	assert.notEqual(plugin.plugins(app)[0], undefined);
});

test('EcopagesJsxPlugin gives each app runtime its own MDX loader at the same root', async () => {
	const plugin = ecopagesJsxPlugin({ radiant: false, mdx: {} });
	const firstApp = await createTestAppConfig({ rootDir: '/tmp/shared-project', integrations: [] });
	const secondApp = await createTestAppConfig({ rootDir: '/tmp/shared-project', integrations: [] });

	const first = plugin.plugins(firstApp)[0];
	const second = plugin.plugins(secondApp)[0];

	assert.notEqual(first, second);
});

test('EcopagesJsxPlugin renders with an EcopagesJsxRenderer that follows the resolved JSX options', async () => {
	await withClearedLightDomGlobals(async () => {
		const plugin = new EcopagesJsxPlugin({
			mdx: {
				extensions: ['.docs.mdx'],
			},
		});

		const appConfig = await createTestAppConfig({
			rootDir: '/tmp/ecopages-jsx-custom-renderer',
			integrations: [plugin],
		});
		await setupTestIntegration(plugin, appConfig);
		const renderer = plugin.getRenderer();
		assert.ok(renderer instanceof EcopagesJsxRenderer);
		const page = (() => '') as EcoComponent;
		page.config = {
			identity: { id: 'custom-renderer-page', file: '/tmp/page.docs.mdx', integration: 'ecopages-jsx' },
		};

		await renderer['integrationHooks'].beforeImportPageModule?.('/tmp/page.tsx');

		assert.equal(typeof globalThis.HTMLElement, 'function');
		assert.notEqual(
			renderer['normalizeImportedPageFile']('/tmp/page.docs.mdx', { default: page } as EcoPageFile).default,
			page,
		);
		assert.equal(
			renderer['normalizeImportedPageFile']('/tmp/page.guide.mdx', { default: page } as EcoPageFile).default,
			page,
		);
		assert.equal(appConfig.rootDir, path.resolve('/tmp/ecopages-jsx-custom-renderer'));
	});
});

test('EcopagesJsxPlugin declares no build plugin without MDX', () => {
	const plugin = ecopagesJsxPlugin({ radiant: false });

	assert.deepEqual(plugin.plugins({ rootDir: '/tmp/project' } as IntegrationRuntimeContext['appConfig']), []);
});

test('EcopagesJsxPlugin contributes a complete server DOM surface when Radiant is enabled', () => {
	assert.equal(ecopagesJsxPlugin().serverDom?.kind, 'complete');
	assert.equal(ecopagesJsxPlugin({ radiant: false }).serverDom, undefined);
});

test('EcopagesJsxPlugin names the MDX endings as content, and none without MDX', () => {
	assert.deepEqual(ecopagesJsxPlugin({ mdx: { extensions: ['.mdx', '.md'] } }).contentExtensions(), ['.mdx', '.md']);
	assert.deepEqual(ecopagesJsxPlugin().contentExtensions(), []);
});
