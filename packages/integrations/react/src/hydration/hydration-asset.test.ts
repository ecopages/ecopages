import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { contentHash } from '@ecopages/core/serve';
import { APP_BROWSER_CLIENT_BUNDLE_ID } from '@ecopages/core/integration';
import { EARLY_CLICK_RECORDER } from '@ecopages/core/internal/server';
import { DEV_TRANSFORM_URL_PREFIX } from '@ecopages/core/integration/build';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';
import { getIslandComponentKey, HydrationAssetService } from './hydration-asset.ts';
import { SourceKeys } from '@ecopages/core/serve';

type HydrationAssetServiceOptions = ConstructorParameters<typeof HydrationAssetService>[0];

/**
 * Casts a partial collaborator double to the constructor option type.
 *
 * @remarks
 * Each test supplies only the methods the code under test calls, so a missing method surfaces as a runtime error in that test.
 */
const fake = <T>(partial: object): T => partial as T;

const devTransformPageUrl = (relativePath: string): string => `${DEV_TRANSFORM_URL_PREFIX}/${relativePath}`;

const routerAdapter: ReactRouterAdapter = {
	name: 'eco-router',
	bootstrap: '@ecopages/react-router/page-bootstrap',
	options: { debug: true },
};

/** A path of the `/app` root of these tests, relative to it as entry names and keys hash it. */
const sourceKey = (file: string) => path.relative(path.resolve('/app'), path.resolve(file));
const islandBundleName = (file: string) =>
	`ecopages-react-island-${BigInt(`0x${contentHash(sourceKey(file), 16)}`).toString()}`;

function createService(overrides: Partial<HydrationAssetServiceOptions> & { hmr?: object; rootDir?: string } = {}) {
	const { hmr, ...options } = overrides;
	const { rootDir = '/app', ...rest } = options as typeof options & { rootDir?: string };
	return new HydrationAssetService({
		sourceKeys: new SourceKeys(rootDir),
		srcDir: '/app/src',
		assetResolver: fake<HydrationAssetServiceOptions['assetResolver']>({}),
		appConfig: fake<HydrationAssetServiceOptions['appConfig']>({ appRuntime: { build: { hmr } } }),
		...rest,
	});
}

describe('HydrationAssetService page assets', () => {
	it('links the Page bootstrap package and the Page module, whichever Page it is', async () => {
		const service = createService();

		const index = await service.createPageBrowserGraphDependencies(path.resolve('/app/src/pages/index.tsx'));
		const about = await service.createPageBrowserGraphDependencies(path.resolve('/app/src/pages/about.tsx'));

		expect(index[0]).toEqual(about[0]);
		expect(index[0]).toMatchObject({
			kind: 'script',
			source: 'node-module',
			importPath: '@ecopages/react/page-bootstrap',
			position: 'head',
			bundle: true,
			attributes: {
				type: 'module',
				defer: '',
				'data-eco-rerun': 'true',
				'data-eco-script-id': 'ecopages-react-page',
				'data-eco-persist': 'true',
				'data-eco-page-bootstrap': 'react',
			},
		});
		expect(index[1]).toMatchObject({ source: 'file', filepath: path.resolve('/app/src/pages/index.tsx') });
		expect(about[1]).toMatchObject({ source: 'file', filepath: path.resolve('/app/src/pages/about.tsx') });
		expect(index[1]).not.toEqual(about[1]);
	});

	it('names a view of a package by its key alike in the build and in a start that never compiled the package', async () => {
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-react-view-key-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const rootDir = path.join(workspace, 'apps', 'site');
		const view = path.join(workspace, 'packages', 'ui', 'src', 'view.tsx');
		mkdirSync(path.dirname(view), { recursive: true });
		mkdirSync(rootDir, { recursive: true });
		writeFileSync(
			path.join(workspace, 'packages', 'ui', 'package.json'),
			JSON.stringify({ name: 'ui', version: '1.0.0' }),
		);
		writeFileSync(view, '');
		const withoutFile = (dependency: object) => ({ ...dependency, filepath: undefined });
		const builder = createService({ rootDir });
		const starter = createService({ rootDir });

		const built = await builder.createPageBrowserGraphDependencies(view);
		const started = await starter.createPageBrowserGraphDependencies('package:ui@1.0.0/src/view.tsx');

		expect(started[1]).toMatchObject({ source: 'file', sourceKey: 'package:ui@1.0.0/src/view.tsx' });
		expect(started.map(withoutFile)).toEqual(built.map(withoutFile));
		expect(started[1]).toMatchObject({
			bundleOptions: { profile: { input: { entrypoint: 'package:ui@1.0.0/src/view.tsx' } } },
		});
	});

	it('reads no file to declare the browser graph of a Page named by its key, on every render', async () => {
		const service = createService();
		const realpath = vi.spyOn(fileSystem, 'realpath');
		const exists = vi.spyOn(fileSystem, 'exists');
		onTestFinished(() => {
			vi.restoreAllMocks();
		});

		await service.createPageBrowserGraphDependencies('src/pages/index.tsx');
		await service.createPageBrowserGraphDependencies('src/pages/index.tsx');

		expect(realpath).not.toHaveBeenCalled();
		expect(exists).not.toHaveBeenCalled();
	});

	it('minifies and tree-shakes the Page module only under a production NODE_ENV', async () => {
		const pageModuleOf = async (nodeEnv: string) => {
			vi.stubEnv('NODE_ENV', nodeEnv);
			try {
				return (await createService().createPageBrowserGraphDependencies('src/pages/index.tsx'))[1];
			} finally {
				vi.unstubAllEnvs();
			}
		};

		const development = await pageModuleOf('development');
		expect(development).not.toHaveProperty('bundleOptions.minify');
		expect(development).not.toHaveProperty('bundleOptions.treeshaking');
		expect(await pageModuleOf('production')).toMatchObject({ bundleOptions: { minify: true, treeshaking: true } });
	});

	it('generates no script text for a Page', async () => {
		const dependencies = await createService({ routerAdapter }).createPageBrowserGraphDependencies(
			path.resolve('/app/src/pages/index.tsx'),
		);

		expect(dependencies.some((dependency) => dependency.source === 'content')).toBe(false);
	});

	it('makes the Page module an entry of the app-wide browser build, excluded from the HTML and preloaded', async () => {
		const service = createService();

		const [, pageModule] = await service.createPageBrowserGraphDependencies(
			path.resolve('/app/src/pages/dashboard/[project].tsx'),
		);

		expect(pageModule).toMatchObject({
			kind: 'script',
			source: 'file',
			packageRole: 'page-module',
			excludeFromHtml: true,
			preload: true,
			bundle: true,
			groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName: 'pages__dashboard___project_' },
			bundleOptions: {
				naming: `ecopages-react-${BigInt(`0x${contentHash('src/pages/dashboard/[project].tsx', 16)}`).toString()}.[ext]`,
				profile: {
					integration: 'react',
					id: 'react-page',
					input: { entrypoint: 'src/pages/dashboard/[project].tsx' },
				},
				splitting: true,
			},
		});
	});

	it('gives every Page key its own grouped entry name, keeping the name of an ordinary Page under the source folder', async () => {
		const service = createService();
		const entryNameOf = async (page: string) => {
			const module = (await service.createPageBrowserGraphDependencies(page))[1];
			return module && 'groupedBundle' in module ? module.groupedBundle?.entryName : undefined;
		};
		const pages = [
			'src/pages/a@b.tsx',
			'src/pages/a_b.tsx',
			'src/pages/a[b].tsx',
			'src/pages/a/b.tsx',
			'src/pages/a__b.tsx',
			'src/pages/[x].tsx',
			'src/pages/_x_.tsx',
			'src/pages/post.tsx',
			'src/pages/post.mdx',
			'package:ui@1.0.0/src/view.tsx',
			'package:ui_1.0.0/src/view.tsx',
			'package:@a/ui@1.0.0/src/view.tsx',
			'package:_a/ui_1.0.0/src/view.tsx',
		];

		const names = await Promise.all(pages.map(entryNameOf));

		expect(new Set(names).size).toBe(pages.length);
		expect(await entryNameOf('src/pages/dashboard/[project].tsx')).toBe('pages__dashboard___project_');
		expect(await entryNameOf('src/pages/blog/[...slug].react.tsx')).toBe('pages__blog___...slug_.react');
		expect(await entryNameOf('package:@a/ui@1.0.0/src/view.tsx')).toBe(
			'~package_3a__40_a_2f_ui_40_1.0.0_2f_src_2f_view.tsx',
		);
	});

	it('replaces the default bootstrap with the one the router adapter names', async () => {
		const [bootstrap] = await createService({ routerAdapter }).createPageBrowserGraphDependencies(
			path.resolve('/app/src/pages/index.tsx'),
		);

		expect(bootstrap).toMatchObject({
			importPath: '@ecopages/react-router/page-bootstrap',
			attributes: { 'data-eco-page-bootstrap': 'eco-router', 'data-eco-script-id': 'ecopages-react-page' },
		});
	});

	it('registers the Page with the HMR manager and serves its module by the dev transform URL in development', async () => {
		const pageModuleUrl = devTransformPageUrl('pages/index.js');
		const registerEntrypoint = vi.fn(async () => pageModuleUrl);
		const markOwnedEntrypoint = vi.fn();
		const service = createService({
			hmr: { isEnabled: () => true, registerEntrypoint },
			hmrPageMetadataCache: fake<HydrationAssetServiceOptions['hmrPageMetadataCache']>({ markOwnedEntrypoint }),
		});

		const [refreshSetup, pageHmrSetup, bootstrap, pageModule] = await service.createPageBrowserGraphDependencies(
			path.resolve('/app/src/pages/index.tsx'),
		);

		expect(registerEntrypoint).toHaveBeenCalledWith(path.resolve('/app/src/pages/index.tsx'));
		expect(markOwnedEntrypoint).toHaveBeenCalledWith(path.resolve('/app/src/pages/index.tsx'));
		expect(refreshSetup).toMatchObject({ source: 'node-module', importPath: '@ecopages/react/refresh-setup' });
		expect(pageHmrSetup).toMatchObject({ source: 'node-module', importPath: '@ecopages/react/page-hmr-setup' });
		expect(bootstrap).toMatchObject({ source: 'node-module', importPath: '@ecopages/react/page-bootstrap' });
		expect(pageModule).toMatchObject({ source: 'file', preload: true, excludeFromHtml: true, hmrRole: 'page' });
		expect(pageModule).not.toHaveProperty('groupedBundle');
	});

	it('links no React Refresh setup under a production NODE_ENV, where React Refresh cannot run', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		try {
			const service = createService({
				hmr: {
					isEnabled: () => true,
					registerEntrypoint: vi.fn(async () => devTransformPageUrl('pages/index.js')),
				},
				hmrPageMetadataCache: fake<HydrationAssetServiceOptions['hmrPageMetadataCache']>({
					markOwnedEntrypoint: vi.fn(),
				}),
			});

			const assets = await service.createPageBrowserGraphDependencies(path.resolve('/app/src/pages/index.tsx'));

			expect(assets).not.toContainEqual(expect.objectContaining({ importPath: '@ecopages/react/refresh-setup' }));
		} finally {
			vi.unstubAllEnvs();
		}
	});
});

describe('HydrationAssetService island assets', () => {
	const islandA = path.resolve('/app/src/components/counter.tsx');
	const islandB = path.resolve('/app/src/components/cart.tsx');
	const config = (id: string, file: string) => ({ identity: { id, file, integration: 'react' } });

	it('collects one island bootstrap and one module entry per island file', async () => {
		const service = createService();

		const entries = await service.collectAppBrowserClientBuildEntries([
			{ file: islandA, config: config('Counter', islandA) },
			{ file: islandA, config: config('Counter2', islandA) },
			{ file: islandB, config: config('Cart', islandB) },
		]);

		const dependencies = entries.map(({ dependency }) => dependency);
		expect(dependencies).toHaveLength(4);
		expect(dependencies[1]).toMatchObject({
			source: 'node-module',
			importPath: '@ecopages/react/island-bootstrap',
			attributes: { 'data-eco-script-id': 'ecopages-react-island-bootstrap', type: 'module' },
		});
		expect(dependencies.slice(2)).toEqual([
			expect.objectContaining({
				source: 'file',
				filepath: islandA,
				excludeFromHtml: true,
				preload: true,
				groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName: islandBundleName(islandA) },
			}),
			expect.objectContaining({
				source: 'file',
				filepath: islandB,
				groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName: islandBundleName(islandB) },
			}),
		]);
		expect(dependencies.slice(1).some((dependency) => dependency.source === 'content')).toBe(false);
		expect(dependencies[2]).toMatchObject({
			bundleOptions: {
				naming: `${islandBundleName(islandA)}.[ext]`,
				profile: {
					integration: 'react',
					id: 'react-island',
					input: {
						entrypoint: sourceKey(islandA),
						groupedEntrypoints: [sourceKey(islandB), sourceKey(islandA)],
					},
				},
			},
		});
	});

	it('links each island bootstrap only where a host of its kind is, so one in place loads no React', async () => {
		const entries = await createService().collectAppBrowserClientBuildEntries([
			{ file: islandA, config: { ...config('Counter', islandA), island: { 'on:visible': true } } },
			{ file: islandB, config: { ...config('Cart', islandB), island: true } },
		]);

		expect(entries.slice(1, 3).map(({ dependency }) => dependency)).toEqual([
			expect.objectContaining({
				importPath: '@ecopages/react/island-bootstrap',
				requiredElementAttribute: 'data-eco-island-module',
			}),
			expect.objectContaining({
				importPath: '@ecopages/react/late-island-bootstrap',
				requiredElementAttribute: 'data-eco-late-island-module',
			}),
		]);
	});

	it('links the inline click recorder only where a host has its clicks recorded', async () => {
		const [recorder] = await createService().collectAppBrowserClientBuildEntries([{ file: islandA }]);

		expect(recorder!.dependency).toMatchObject({
			kind: 'script',
			source: 'content',
			inline: true,
			position: 'head',
			content: EARLY_CLICK_RECORDER,
			requiredElementAttribute: 'data-eco-early-clicks',
		});
	});

	it('collects nothing for a page without islands', async () => {
		expect(await createService().collectAppBrowserClientBuildEntries([])).toEqual([]);
	});

	it('processes the island dependencies together with the lazy entries through one asset service call', async () => {
		const assetProcessingIntegration = { name: 'react' };
		const processDependencies = vi.fn(async () => []);
		const service = createService({
			assetProcessingIntegration,
			assetResolver: fake<HydrationAssetServiceOptions['assetResolver']>({
				processDependencies,
			}),
		});
		const lazyEntry = { kind: 'script', source: 'file', filepath: '/app/lazy.ts' } as const;

		await service.buildPageClientAssets({
			islands: [{ file: islandA, config: config('Counter', islandA) }],
			lazyEntries: [lazyEntry],
		});

		expect(processDependencies).toHaveBeenCalledTimes(1);
		expect(processDependencies).toHaveBeenCalledWith(
			[
				expect.objectContaining({ content: EARLY_CLICK_RECORDER }),
				expect.objectContaining({ importPath: '@ecopages/react/island-bootstrap' }),
				expect.objectContaining({ filepath: islandA }),
				lazyEntry,
			],
			assetProcessingIntegration,
		);
	});

	it('preloads an island module only for an Island Host that names its URL, and a Page module always', async () => {
		const service = createService();

		const islands = await service.collectAppBrowserClientBuildEntries([{ file: islandA }]);
		const page = await service.createPageBrowserGraphDependencies(path.resolve('/app/src/pages/index.tsx'));

		expect(islands.at(-1)!.dependency).toMatchObject({
			filepath: islandA,
			preload: true,
			requiredElementAttribute: 'data-eco-island-module',
			requiredElementNamesUrl: true,
		});
		expect(page.at(-1)).toMatchObject({ preload: true });
		expect(page.at(-1)).not.toHaveProperty('requiredElementAttribute');
	});

	it('processes nothing for a page without islands or lazy entries', async () => {
		const processDependencies = vi.fn();
		const service = createService({
			assetResolver: fake<HydrationAssetServiceOptions['assetResolver']>({
				processDependencies,
			}),
		});

		expect(await service.buildPageClientAssets({ islands: [] })).toEqual([]);
		expect(processDependencies).not.toHaveBeenCalled();
	});

	it('registers every island file with the HMR manager in one call in development and ungroups its module', async () => {
		const registerEntrypoints = vi.fn(async (files: readonly string[]) =>
			files.map(() => '/assets/__eco_dev__/components/counter.js'),
		);
		const service = createService({ hmr: { isEnabled: () => true, registerEntrypoints } });

		const entries = await service.collectAppBrowserClientBuildEntries([
			{ file: islandA, config: config('Counter', islandA) },
			{ file: islandB, config: config('Cart', islandB) },
		]);

		expect(registerEntrypoints).toHaveBeenCalledOnce();
		expect(registerEntrypoints).toHaveBeenCalledWith([islandA, islandB]);
		expect(entries[1]?.dependency).toMatchObject({
			source: 'node-module',
			importPath: '@ecopages/react/refresh-setup',
		});
		expect(entries[2]?.dependency).toMatchObject({
			source: 'node-module',
			importPath: '@ecopages/react/island-hmr-setup',
		});
		expect(entries[3]?.dependency).toMatchObject({
			source: 'node-module',
			importPath: '@ecopages/react/island-bootstrap',
		});
		expect(entries[4]?.dependency).toMatchObject({ source: 'file', filepath: islandA, hmrRole: 'page' });
		expect(entries[4]?.dependency).not.toHaveProperty('groupedBundle');
	});

	it('resolves the module URL of an island file by the dev transform URL in development', async () => {
		const registerEntrypoint = vi.fn(async () => '/assets/__eco_dev__/components/counter.js');
		const service = createService({ hmr: { isEnabled: () => true, registerEntrypoint } });

		expect(await service.resolveIslandModuleUrl(islandA)).toBe('/assets/__eco_dev__/components/counter.js');
	});

	it('resolves the module URL of an island file from the output the production build recorded', async () => {
		const lookupEntrySource = vi.fn((file: string) =>
			file === sourceKey(islandA) ? { kind: 'script' as const, srcUrl: '/assets/counter-1a2b.js' } : undefined,
		);
		const appConfig = { rootDir: '/app' } as HydrationAssetServiceOptions['appConfig'];
		const service = createService({ appConfig });
		const runtime = await import('@ecopages/core/integration');
		const requireRuntime = vi
			.spyOn(runtime, 'requireAppRuntime')
			.mockReturnValue({ processedAssets: { lookupEntrySource } } as never);

		try {
			expect(await service.resolveIslandModuleUrl(islandA)).toBe('/assets/counter-1a2b.js');
			expect(await service.resolveIslandModuleUrl(islandB)).toBeUndefined();
		} finally {
			requireRuntime.mockRestore();
		}
	});

	it('names an island of a linked package outside the root the same from a root at any depth', async () => {
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-react-island-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		const island = path.join(packageDir, 'src', 'counter.tsx');
		writeFileSync(island, '');
		const entryNameFrom = async (rootDir: string) => {
			const entries = await createService({
				rootDir,
				srcDir: path.join(rootDir, 'src'),
			}).collectAppBrowserClientBuildEntries([{ file: island, config: config('Counter', island) }]);
			const module = entries
				.map(({ dependency }) => dependency)
				.find((dependency) => dependency.source === 'file');
			return module && 'groupedBundle' in module ? module.groupedBundle?.entryName : undefined;
		};

		const built = await entryNameFrom(path.join(workspace, 'apps', 'site'));

		expect(built).toMatch(/^ecopages-react-island-\d+$/);
		expect(await entryNameFrom(path.join(workspace, 'deploy', 'a', 'b', 'site'))).toBe(built);
	});

	it('keeps the component key stable per file and identity', () => {
		const first = getIslandComponentKey(sourceKey(islandA), config('Counter', islandA));

		expect(first).toBe(getIslandComponentKey(sourceKey(islandA), config('Counter', islandA)));
		expect(first).not.toBe(getIslandComponentKey(sourceKey(islandA), config('Other', islandA)));
	});
});
