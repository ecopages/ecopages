import { describe, expect, test, beforeEach, afterEach, onTestFinished, vi, type Mock } from 'vitest';
import { path } from '@ecopages/file-system/path';
import os from 'node:os';
import { mkdirSync, mkdtempSync, writeFileSync, utimesSync, rmSync, realpathSync, symlinkSync } from 'node:fs';
import { fileSystem, type FileStats, type WatchOptions } from '@ecopages/file-system';
import { appLogger } from '../global/app-logger.ts';
import { ProjectWatcher, type ProjectWatcherConfig } from './project-watcher';
import type { EcoPagesAppConfig, IHmrManager } from '../config/internal-types.ts';
import { isPathInside } from '../utils/path-containment.ts';
import type { IClientBridge } from '../config/internal-types.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { RouteRegistry } from '../router/server/route-registry.ts';
import { requireAppRuntime, requireBuildRuntime } from '../utils/app-runtime.ts';
import { getDevelopmentInvalidationService } from '../dev/invalidation/development-invalidation.service.ts';
import type { AppModuleLoaderContract } from '../build/server/app-module-loader.service.ts';
import {
	createMockHmrManager,
	createMockBridge,
	installFakeFileSystemWatch,
	registerMockEntrypoint,
	subscribeWithFakeFileSystemWatch,
	type FakeFileSystemWatchOptions,
} from './project-watcher.test-helpers.ts';
import { matchUrl } from '../router/server/request-path.test-utils.ts';

/** A module loader member for tests that import no view by its source key. */
const rejectSourceImport = async (): Promise<never> => {
	throw new Error('This test imports no view by its source key.');
};

const createMockConfig = async (rootDir = path.resolve('/test/project')): Promise<EcoPagesAppConfig> => {
	return await finalizeEcoPagesConfig({ rootDir });
};

/**
 * A processor that owns `.css` as a stylesheet asset and also watches `.tsx`.
 */
function stylesheetProcessor(onChanges: Mock<() => Promise<void>>): never {
	return {
		getWatchConfig: vi.fn(() => ({
			paths: [path.resolve('/test/project/src')],
			extensions: ['.css', '.tsx'],
			onChanges,
		})),
		getAssetCapabilities: vi.fn(() => [{ kind: 'stylesheet', extensions: ['*.css'] }]),
		canProcessAsset: vi.fn(
			(kind: string, filepath?: string) => kind === 'stylesheet' && filepath?.endsWith('.css'),
		),
	} as never;
}

/** Puts a dev server graph whose edit marks the test can read on `config`'s runtime. */
function stubDevServerGraph(config: EcoPagesAppConfig) {
	const graph = { restartsOn: () => false, markDirty: vi.fn(), markPluginModulesStale: vi.fn() };
	requireAppRuntime(config).devServerGraph = graph as never;
	return graph;
}

/** A router stub's route ownership: the files of the pages directory, as a router with no linked folder owns, which has no route path to give a reported path (`routePathsOf`). */
function routesIn(config: EcoPagesAppConfig): (filePath: string) => boolean {
	return (filePath) => isPathInside(path.resolve(filePath), config.absolutePaths.pagesDir);
}

describe('ProjectWatcher', () => {
	let Config: EcoPagesAppConfig;
	let HmrManager: IHmrManager;
	let Bridge: IClientBridge;
	let RefreshCallback: Mock<() => Promise<void>>;

	beforeEach(async () => {
		Config = await createMockConfig();
		HmrManager = createMockHmrManager();
		Bridge = createMockBridge();
		RefreshCallback = vi.fn(async () => {});
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const subscribe = (overrides: Partial<ProjectWatcherConfig> = {}, options?: FakeFileSystemWatchOptions) =>
		subscribeWithFakeFileSystemWatch(
			{
				config: Config,
				refreshRouterRoutesCallback: RefreshCallback,
				hmrManager: HmrManager,
				bridge: Bridge,
				changeDebounceMs: 0,
				...overrides,
			},
			options,
		);

	describe('directory changes', () => {
		test('batches filesystem Pages directory events into one route refresh', async () => {
			vi.useFakeTimers();
			const { emit } = await subscribe({ changeDebounceMs: 50 });
			const sourceDirectory = path.join(Config.absolutePaths.pagesDir, 'blog');
			const destinationDirectory = path.join(Config.absolutePaths.pagesDir, 'posts');

			void emit('addDir', sourceDirectory);
			void emit('unlinkDir', destinationDirectory);
			await vi.advanceTimersByTimeAsync(50);

			expect(RefreshCallback).toHaveBeenCalledOnce();
			expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();
			expect(Bridge.reload).not.toHaveBeenCalled();
		});

		test.each([
			['addDir', 'pagesDir', 1],
			['unlinkDir', 'pagesDir', 1],
			['addDir', 'includesDir', 0],
			['unlinkDir', 'includesDir', 0],
		] as const)('a %s event in the %s refreshes routes %i times', async (event, directory, refreshes) => {
			const { emit } = await subscribe();

			await emit(event, path.join(Config.absolutePaths[directory], 'blog'));

			expect(RefreshCallback).toHaveBeenCalledTimes(refreshes);
			expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();
		});
	});

	describe('ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS', () => {
		afterEach(() => {
			vi.unstubAllEnvs();
		});

		test.each(['abc', '-5', 'Infinity'])(
			'falls back to the default window with a warning for %s',
			async (value) => {
				vi.useFakeTimers();
				vi.stubEnv('ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS', value);
				const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
				const { emit } = await subscribe({ changeDebounceMs: undefined });
				const pageFilePath = path.join(Config.absolutePaths.pagesDir, 'contact.tsx');

				void emit('change', pageFilePath);
				await vi.advanceTimersByTimeAsync(100);
				expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();

				await vi.advanceTimersByTimeAsync(60);
				expect(HmrManager.handleFileChanges).toHaveBeenCalledOnce();
				expect(warn).toHaveBeenCalledWith(expect.stringContaining('ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS'));
			},
		);

		test('uses a valid value from the environment', async () => {
			vi.useFakeTimers();
			vi.stubEnv('ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS', '400');
			const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
			const { emit } = await subscribe({ changeDebounceMs: undefined });

			void emit('change', path.join(Config.absolutePaths.pagesDir, 'contact.tsx'));
			await vi.advanceTimersByTimeAsync(300);
			expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();

			await vi.advanceTimersByTimeAsync(110);
			expect(HmrManager.handleFileChanges).toHaveBeenCalledOnce();
			expect(warn).not.toHaveBeenCalled();
		});
	});

	describe('handleError', () => {
		test('should broadcast error message and log', () => {
			const watcher = new ProjectWatcher({
				config: Config,
				refreshRouterRoutesCallback: RefreshCallback,
				hmrManager: HmrManager,
				bridge: Bridge,
			});
			const error = new Error('Test error');
			const errorLog = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
			watcher.handleError(error);

			expect(HmrManager.broadcast).toHaveBeenCalledWith({
				type: 'error',
				message: 'Test error',
			});
			expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(error.stack ?? 'Test error'));
		});

		test('should handle non-Error objects', () => {
			const watcher = new ProjectWatcher({
				config: Config,
				refreshRouterRoutesCallback: RefreshCallback,
				hmrManager: HmrManager,
				bridge: Bridge,
			});
			watcher.handleError('string error');

			expect(HmrManager.broadcast).not.toHaveBeenCalled();
		});
	});

	describe('file events', () => {
		test('routes a Page created in a linked folder, and forgets it on delete under the path its route used, though the watcher names the real path', async () => {
			const rootDir = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-linked-page-'))));
			onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
			const config = await createMockConfig(rootDir);
			const { pagesDir } = config.absolutePaths;
			const realFile = path.join(rootDir, 'docs-elsewhere/added.html');
			const linkFile = path.join(pagesDir, 'guide/added.html');
			mkdirSync(pagesDir, { recursive: true });
			mkdirSync(path.dirname(realFile));
			writeFileSync(path.join(pagesDir, 'index.html'), '<main>home</main>');
			symlinkSync('../../docs-elsewhere', path.join(pagesDir, 'guide'));
			writeFileSync(path.join(rootDir, 'docs-elsewhere/intro.html'), '<main>intro</main>');
			const runtime = requireAppRuntime(config);
			const router = new RouteRegistry({
				pagesDir,
				appConfig: config,
				origin: 'http://localhost:3000',
				templatesExt: config.templatesExt,
				buildMode: false,
				pageModuleAdapter: { loadPageModule: async () => ({}) },
			});
			await router.init();
			runtime.router = router;
			const { emit } = await subscribe({ config, refreshRouterRoutesCallback: () => router.reload() });
			writeFileSync(realFile, '<main>added</main>');
			await emit('add', realFile);
			expect(matchUrl(router, 'http://localhost:3000/guide/added')).not.toBeNull();
			const graphKey = {
				integrationName: 'ecopages-html',
				routeFile: linkFile,
				dependencyInstanceKey: '',
				entryFingerprint: `file:${linkFile}`,
				policy: 'development' as const,
			};
			await runtime.pageBrowserGraphSession.resolveGraph(graphKey, new Set([linkFile]), async () => ({
				result: { entryAssets: [], chunkAssets: [] },
				dependencyPaths: new Set([linkFile]),
			}));
			runtime.build!.buildInputIndex.register({ consumer: 'server-route-module', key: linkFile }, [realFile]);

			rmSync(realFile);
			await emit('unlink', realFile);

			expect(
				runtime.pageBrowserGraphSession.getGraphByRoute('ecopages-html', linkFile, 'development'),
			).toBeUndefined();
			for (const key of [linkFile, realFile]) {
				expect(runtime.build!.buildInputIndex.sourcePaths({ consumer: 'server-route-module', key })).toEqual(
					[],
				);
			}
			expect(matchUrl(router, 'http://localhost:3000/guide/added')).toBeNull();
		});

		/**
		 * One row per routing decision the watcher applies to a single file event.
		 *
		 * @remarks
		 * `planFileChange` in `development-invalidation.service.test.ts` owns the classification of a path. These rows own
		 * what the watcher does with that plan: copy the file, refresh routes, notify processors, delegate to HMR
		 * or reload the browser. Every row asserts all four effects, so a decision that leaks into another effect fails.
		 */
		interface RoutingCase {
			name: string;
			file: (config: EcoPagesAppConfig) => string;
			event?: 'change' | 'add' | 'unlink';
			arrange?: (context: {
				config: EcoPagesAppConfig;
				onChanges: Mock<() => Promise<void>>;
				hmr: IHmrManager;
			}) => void;
			expected: {
				hmr: { broadcast: boolean } | null;
				reload: boolean;
				refreshRoutes: boolean;
				processorNotified: boolean;
			};
		}

		const delegated = { hmr: { broadcast: true }, reload: false, refreshRoutes: false, processorNotified: false };
		const reloaded = { hmr: null, reload: true, refreshRoutes: false, processorNotified: false };

		const routingCases: RoutingCase[] = [
			{
				name: 'a public file',
				file: (c) => path.join(c.absolutePaths.publicDir, 'favicon.ico'),
				expected: reloaded,
			},
			{
				name: 'a created public file, which may now collide with a file route',
				file: (c) => path.join(c.absolutePaths.publicDir, 'feed.xml'),
				event: 'add',
				expected: { ...reloaded, refreshRoutes: true },
			},
			{
				name: 'a deleted public file, which may have kept a file route from registering',
				file: (c) => path.join(c.absolutePaths.publicDir, 'feed.xml'),
				event: 'unlink',
				expected: { ...reloaded, refreshRoutes: true },
			},
			{
				name: 'a public file in a subdirectory',
				file: (c) => path.join(c.absolutePaths.publicDir, 'images', 'logo.png'),
				expected: reloaded,
			},
			{
				name: 'a public file before a catch-all additionalWatchPaths glob',
				file: (c) => path.join(c.absolutePaths.publicDir, 'icon.png'),
				arrange: ({ config }) => {
					config.additionalWatchPaths = ['**/*'];
				},
				expected: reloaded,
			},
			{
				name: 'a page',
				file: (c) => path.join(c.absolutePaths.pagesDir, 'about.tsx'),
				expected: { ...delegated, refreshRoutes: true },
			},
			{
				name: 'a page registered as an HMR entrypoint',
				file: (c) => path.join(c.absolutePaths.pagesDir, 'contact.tsx'),
				arrange: ({ config, hmr }) =>
					registerMockEntrypoint(hmr, path.join(config.absolutePaths.pagesDir, 'contact.tsx')),
				expected: { ...delegated, refreshRoutes: true },
			},
			{
				name: 'a page that is created',
				file: (c) => path.join(c.absolutePaths.pagesDir, 'new-page.tsx'),
				event: 'add',
				expected: { ...delegated, refreshRoutes: true },
			},
			{
				name: 'a stylesheet in the pages directory',
				file: (c) => path.join(c.absolutePaths.pagesDir, 'index.css'),
				expected: delegated,
			},
			{
				name: 'an include template',
				file: (c) => path.join(c.absolutePaths.includesDir, 'seo.kita.tsx'),
				expected: delegated,
			},
			{
				name: 'an include template with a processor that watches it',
				file: (c) => path.join(c.absolutePaths.includesDir, 'seo.kita.tsx'),
				arrange: ({ config, onChanges }) => config.processors.set('css', stylesheetProcessor(onChanges)),
				expected: { ...delegated, processorNotified: true },
			},
			{
				name: 'a registered script entrypoint with a processor that watches it',
				file: (c) => path.join(c.absolutePaths.srcDir, 'components/theme-toggle.tsx'),
				arrange: ({ config, onChanges, hmr }) => {
					const scriptPath = path.join(config.absolutePaths.srcDir, 'components/theme-toggle.tsx');
					config.processors.set('css', stylesheetProcessor(onChanges));
					registerMockEntrypoint(hmr, scriptPath, 'script');
				},
				expected: { ...delegated, processorNotified: true },
			},
			{
				name: 'a source file with no processors',
				file: (c) => path.join(c.absolutePaths.srcDir, 'components', 'Button.tsx'),
				expected: delegated,
			},
			{
				name: 'a source file shared by a server route and a browser entrypoint',
				file: (c) => path.join(c.absolutePaths.srcDir, 'components', 'Shared.tsx'),
				arrange: ({ config }) => {
					const sharedFile = path.join(config.absolutePaths.srcDir, 'components', 'Shared.tsx');
					requireBuildRuntime(config).buildInputIndex.register(
						{ consumer: 'server-route-module', key: path.join(config.absolutePaths.pagesDir, 'index.tsx') },
						[sharedFile],
					);
					requireBuildRuntime(config).buildInputIndex.register(
						{
							consumer: 'entrypoint',
							key: path.join(config.absolutePaths.srcDir, 'components', 'island.tsx'),
						},
						[sharedFile],
					);
				},
				expected: { hmr: { broadcast: false }, reload: true, refreshRoutes: false, processorNotified: false },
			},
			{
				name: 'a source file that no additionalWatchPaths entry matches',
				file: (c) => path.join(c.absolutePaths.srcDir, 'components', 'Button.tsx'),
				arrange: ({ config }) => {
					config.additionalWatchPaths = ['**/*.config.ts'];
				},
				expected: delegated,
			},
			{
				name: 'a source file a processor does not handle',
				file: (c) => path.join(c.absolutePaths.srcDir, 'app.js'),
				arrange: ({ config }) =>
					config.processors.set('css', {
						getWatchConfig: vi.fn(() => ({
							paths: [path.resolve('/test/project/src')],
							extensions: ['.css'],
						})),
					} as never),
				expected: delegated,
			},
			{
				name: 'a source file when a processor has no watch config',
				file: (c) => path.join(c.absolutePaths.srcDir, 'app.js'),
				arrange: ({ config }) =>
					config.processors.set('no-watch', { getWatchConfig: vi.fn(() => null) } as never),
				expected: delegated,
			},
			{
				name: 'a source file with a processor that only owns stylesheet assets',
				file: (c) => path.join(c.absolutePaths.srcDir, 'components', 'Button.tsx'),
				arrange: ({ config, onChanges }) => config.processors.set('css', stylesheetProcessor(onChanges)),
				expected: { ...delegated, processorNotified: true },
			},
			{
				name: 'a deleted source file',
				file: (c) => path.join(c.absolutePaths.srcDir, 'components', 'Button.tsx'),
				event: 'unlink',
				expected: { hmr: { broadcast: false }, reload: true, refreshRoutes: false, processorNotified: false },
			},
			{
				name: 'a processor-owned stylesheet',
				file: (c) => path.join(c.absolutePaths.srcDir, 'styles', 'main.css'),
				arrange: ({ config, onChanges }) => config.processors.set('css', stylesheetProcessor(onChanges)),
				expected: { hmr: null, reload: false, refreshRoutes: false, processorNotified: true },
			},
			{
				name: 'a script asset a processor owns',
				file: (c) => path.join(c.absolutePaths.srcDir, 'content.mdx'),
				arrange: ({ config }) =>
					config.processors.set('mdx', {
						getWatchConfig: vi.fn(() => ({
							paths: [path.resolve('/test/project/src')],
							extensions: ['.mdx'],
						})),
						getAssetCapabilities: vi.fn(() => [{ kind: 'script', extensions: ['*.mdx'] }]),
						canProcessAsset: vi.fn(
							(kind: string, filepath?: string) => kind === 'script' && filepath?.endsWith('.mdx'),
						),
					} as never),
				expected: { hmr: null, reload: false, refreshRoutes: false, processorNotified: false },
			},
			{
				name: 'a file matching an additionalWatchPaths glob',
				file: () => path.resolve('/test/project/app.config.ts'),
				arrange: ({ config }) => {
					config.additionalWatchPaths = ['**/*.config.ts'];
				},
				expected: reloaded,
			},
			{
				name: 'a file named exactly by additionalWatchPaths',
				file: () => path.resolve('/test/project/tailwind.config.ts'),
				arrange: ({ config }) => {
					config.additionalWatchPaths = [path.resolve('/test/project/tailwind.config.ts')];
				},
				expected: reloaded,
			},
			{
				name: 'an additionalWatchPaths file a processor also watches',
				file: () => path.resolve('/test/project/app.config.ts'),
				arrange: ({ config, onChanges }) => {
					config.additionalWatchPaths = ['**/*.config.ts'];
					config.processors.set('ts', {
						getWatchConfig: vi.fn(() => ({
							paths: [path.resolve('/test/project')],
							extensions: ['.ts'],
							onChanges,
						})),
					} as never);
				},
				expected: { ...reloaded, processorNotified: true },
			},
		];

		test.each(routingCases)('routes $name', async ({ file, event = 'change', arrange, expected }) => {
			const onChanges = vi.fn(async () => {});
			arrange?.({ config: Config, onChanges, hmr: HmrManager });
			const filePath = file(Config);
			const { emit } = await subscribe();

			await emit(event, filePath);

			if (expected.hmr) {
				expect(HmrManager.handleFileChanges).toHaveBeenCalledOnce();
				expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(filePath)], expected.hmr);
			} else {
				expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();
			}
			expect(Bridge.reload).toHaveBeenCalledTimes(expected.reload ? 1 : 0);
			expect(RefreshCallback).toHaveBeenCalledTimes(expected.refreshRoutes ? 1 : 0);
			if (expected.processorNotified) {
				expect(onChanges).toHaveBeenCalledOnce();
				expect(onChanges).toHaveBeenCalledWith({
					created: event === 'add' ? [path.resolve(filePath)] : [],
					changed: event === 'change' ? [path.resolve(filePath)] : [],
					deleted: event === 'unlink' ? [path.resolve(filePath)] : [],
					bridge: expect.anything(),
				});
			} else {
				expect(onChanges).not.toHaveBeenCalled();
			}
		});

		test('tells the dev server a file no HMR strategy processes changed, so a compile that read it is redone', async () => {
			Config.additionalWatchPaths = ['**/*.txt'];
			const choice = path.resolve('/test/project/src/choice.txt');
			const { emit } = await subscribe();

			await emit('change', choice);

			expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();
			expect(HmrManager.markFilesChanged).toHaveBeenCalledWith([choice]);
		});

		test.each([
			['add', 1],
			['change', 1],
			['unlink', 0],
		] as const)('checks a %s public file against the file routes %i times', async (event, checks) => {
			const assertNoPublicAssetClash = vi.fn();
			requireAppRuntime(Config).router = {
				assertNoPublicAssetClash,
				containsRouteSource: routesIn(Config),
				routePathsOf: () => [],
			} as unknown as RouteRegistry;
			const publicFile = path.join(Config.absolutePaths.publicDir, 'feed.xml');
			const { emit } = await subscribe();

			await emit(event, publicFile);

			expect(assertNoPublicAssetClash).toHaveBeenCalledTimes(checks);
			if (checks) expect(assertNoPublicAssetClash).toHaveBeenCalledWith(path.resolve(publicFile));
		});

		test('refreshes routes before checking a public file of the same batch, so a route rename and the new file recover together', async () => {
			vi.useFakeTimers();
			const clashing = {
				containsRouteSource: routesIn(Config),
				routePathsOf: () => [],
				assertNoPublicAssetClash: () => {
					throw new Error('src/pages/feed.xml.api.ts and src/public/feed.xml both claim "/feed.xml".');
				},
			} as unknown as RouteRegistry;
			const renamed = {
				assertNoPublicAssetClash: vi.fn(),
				containsRouteSource: routesIn(Config),
				routePathsOf: () => [],
			} as unknown as RouteRegistry;
			requireAppRuntime(Config).router = clashing;
			const refresh = vi.fn(async () => {
				requireAppRuntime(Config).router = renamed;
			});
			vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const { emit } = await subscribe({ changeDebounceMs: 50, refreshRouterRoutesCallback: refresh });

			const settled = Promise.all([
				emit('unlink', path.join(Config.absolutePaths.pagesDir, 'feed.xml.api.ts')),
				emit('add', path.join(Config.absolutePaths.pagesDir, 'other.xml.api.ts')),
				emit('add', path.join(Config.absolutePaths.publicDir, 'feed.xml')),
			]);
			await vi.advanceTimersByTimeAsync(50);
			await settled;

			expect(refresh).toHaveBeenCalledOnce();
			expect(renamed.assertNoPublicAssetClash).toHaveBeenCalledWith(
				path.resolve(path.join(Config.absolutePaths.publicDir, 'feed.xml')),
			);
		});

		test('applies the rest of a batch whose public file collides with a file route, and still reports the clash', async () => {
			vi.useFakeTimers();
			Config.additionalWatchPaths = ['**/*.txt'];
			requireAppRuntime(Config).router = {
				containsRouteSource: routesIn(Config),
				routePathsOf: () => [],
				assertNoPublicAssetClash: () => {
					throw new Error('src/pages/about.txt.api.ts and src/public/about.txt both claim "/about.txt".');
				},
			} as unknown as RouteRegistry;
			const errors = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const choice = path.resolve(Config.absolutePaths.srcDir, 'choice.txt');
			const { emit } = await subscribe({ changeDebounceMs: 50 });

			const settled = Promise.all([
				emit('change', choice),
				emit('add', path.join(Config.absolutePaths.publicDir, 'about.txt')),
			]);
			await vi.advanceTimersByTimeAsync(50);
			await settled;

			expect(HmrManager.markFilesChanged).toHaveBeenCalledWith(expect.arrayContaining([choice]));
			expect(errors.mock.calls.flat().join(' ')).toContain('both claim "/about.txt"');
		});

		test('copies a created public file that collides with a file route, so renaming the route serves it', async () => {
			const rootDir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-public-clash-')));
			try {
				const config = await createMockConfig(rootDir);
				requireAppRuntime(config).router = {
					containsRouteSource: routesIn(config),
					routePathsOf: () => [],
					assertNoPublicAssetClash: () => {
						throw new Error('src/pages/feed.xml.api.ts and src/public/feed.xml both claim "/feed.xml".');
					},
				} as unknown as RouteRegistry;
				const publicFile = path.join(config.absolutePaths.publicDir, 'feed.xml');
				mkdirSync(path.dirname(publicFile), { recursive: true });
				writeFileSync(publicFile, '<feed />');
				vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
				const { emit } = await subscribe({ config });

				await emit('add', publicFile).catch(() => undefined);

				expect(fileSystem.exists(path.join(config.absolutePaths.distDir, 'feed.xml'))).toBe(true);
			} finally {
				rmSync(rootDir, { recursive: true, force: true });
			}
		});

		test('should only invalidate server modules for route and server source changes', async () => {
			const pageFilePath = path.join(Config.absolutePaths.pagesDir, 'about.tsx');
			const cssFilePath = path.join(Config.absolutePaths.srcDir, 'styles', 'main.css');
			const graph = stubDevServerGraph(Config);
			Config.processors.set('css', stylesheetProcessor(vi.fn(async () => {})));
			const { emit } = await subscribe();

			await emit('change', pageFilePath);
			expect(graph.markDirty).toHaveBeenCalledExactlyOnceWith([path.resolve(pageFilePath)]);

			await emit('change', cssFilePath);
			expect(graph.markDirty).toHaveBeenCalledOnce();
		});

		test('delegates dotenv changes to the runtime restart owner', async () => {
			const onRestartRequest = vi.fn(async () => {});
			const { emit } = await subscribe({ onRestartRequest });
			const envPath = path.join(Config.rootDir, '.env.local');

			await emit('change', envPath);

			await vi.waitFor(() => expect(onRestartRequest).toHaveBeenCalledOnce());
			expect(onRestartRequest).toHaveBeenCalledWith(envPath);
			expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();
			expect(Bridge.reload).not.toHaveBeenCalled();
		});

		test('lets a restart owner close the watcher without waiting on its own change task', async () => {
			let restartWatcher: ProjectWatcher | undefined;
			const onRestartRequest = vi.fn(async () => {
				await restartWatcher?.close();
			});
			const subscription = await subscribe({ onRestartRequest });
			restartWatcher = subscription.watcher;

			await subscription.emit('change', path.join(Config.rootDir, '.env'));

			await vi.waitFor(() => expect(onRestartRequest).toHaveBeenCalledOnce());
			await expect(onRestartRequest.mock.results[0]?.value).resolves.toBeUndefined();
		});

		test('restarts when a file the config imports changes', async () => {
			const optionsPath = path.join(Config.rootDir, 'mdx-plugin-options.ts');
			Config.absolutePaths.configModuleFiles = [Config.absolutePaths.config, optionsPath];
			const onRestartRequest = vi.fn(async () => {});
			const { emit } = await subscribe({ onRestartRequest });

			await emit('change', optionsPath);

			await vi.waitFor(() => expect(onRestartRequest).toHaveBeenCalledOnce());
			expect(onRestartRequest).toHaveBeenCalledWith(optionsPath);
			expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();
		});

		test("marks stale the dev server graph and browser modules that read a Processor's modules once the Processor handled a change", async () => {
			const calls: string[] = [];
			const imagePath = path.join(Config.rootDir, 'src/images/new.png');
			Config.processors.set('images', {
				name: 'images',
				getWatchConfig: vi.fn(() => ({
					paths: [path.join(Config.rootDir, 'src/images')],
					extensions: ['.png'],
					onChanges: vi.fn(async () => {
						calls.push('processor');
					}),
				})),
				getAssetCapabilities: vi.fn(() => [{ kind: 'image', extensions: ['*.png'] }]),
				canProcessAsset: vi.fn((_kind: string, filePath?: string) => filePath?.endsWith('.png')),
			} as never);
			const runtime = requireAppRuntime(Config);
			runtime.build!.buildManifest = {
				...runtime.build!.buildManifest,
				processorPlugins: new Map([['images', ['app-images']]]),
			};
			runtime.devServerGraph = {
				restartsOn: () => false,
				markDirty: vi.fn(),
				markPluginModulesStale: vi.fn((plugins: readonly string[]) => calls.push(`graph ${plugins.join()}`)),
			} as never;
			vi.mocked(HmrManager.markPluginModulesStale).mockImplementation((plugins) =>
				calls.push(`browser ${plugins.join()}`),
			);
			const { emit } = await subscribe();

			await emit('add', imagePath);

			await vi.waitFor(() => expect(calls).toEqual(['processor', 'graph app-images', 'browser app-images']));
		});

		test.each(['entry.md', 'entry.json', 'entry.mdx'])(
			'refreshes every open page once a Processor handled a created %s input, and sends the input to no strategy',
			async (name) => {
				const entryPath = path.join(Config.rootDir, 'src/content/posts', name);
				Config.processors.set('ecopages-content-processor', {
					name: 'ecopages-content-processor',
					getWatchConfig: vi.fn(() => ({
						paths: [path.join(Config.rootDir, 'src/content')],
						extensions: ['.md', '.json', '.mdx'],
						onChanges: vi.fn(async () => undefined),
					})),
					getAssetCapabilities: vi.fn(() => []),
					canProcessAsset: vi.fn(() => false),
				} as never);
				const runtime = requireAppRuntime(Config);
				const build = requireBuildRuntime(Config);
				build.buildManifest = {
					...build.buildManifest,
					processorPlugins: new Map([['ecopages-content-processor', ['app-content']]]),
				};
				runtime.devServerGraph = {
					restartsOn: () => false,
					markDirty: vi.fn(),
					markPluginModulesStale: vi.fn(),
				} as never;
				const { emit } = await subscribe();

				await emit('add', entryPath);

				await vi.waitFor(() =>
					expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([], {
						broadcast: true,
						refreshPages: true,
					}),
				);
				expect(Bridge.reload).not.toHaveBeenCalled();
			},
		);

		test("leaves the dev server graph alone when a Processor's extension matches a file outside its watch paths", async () => {
			const onChanges = vi.fn(async () => undefined);
			const markPluginModulesStale = vi.fn();
			Config.processors.set('ecopages-content-processor', {
				name: 'ecopages-content-processor',
				getWatchConfig: vi.fn(() => ({
					paths: [path.join(Config.rootDir, 'src/content')],
					extensions: ['.tsx'],
					onChanges,
				})),
				getAssetCapabilities: vi.fn(() => []),
				canProcessAsset: vi.fn(() => false),
			} as never);
			const runtime = requireAppRuntime(Config);
			runtime.build!.buildManifest = {
				...runtime.build!.buildManifest,
				processorPlugins: new Map([['ecopages-content-processor', ['app-content']]]),
			};
			runtime.devServerGraph = { restartsOn: () => false, markDirty: vi.fn(), markPluginModulesStale } as never;
			const { emit } = await subscribe();

			await emit('change', path.join(Config.rootDir, 'src/components/button.tsx'));

			await vi.waitFor(() => expect(onChanges).toHaveBeenCalledOnce());
			expect(markPluginModulesStale).not.toHaveBeenCalled();
			expect(HmrManager.markPluginModulesStale).not.toHaveBeenCalled();
		});

		test('marks an unopened page dirty without rebuilding it', async () => {
			const pageFilePath = path.join(Config.absolutePaths.pagesDir, 'contact.tsx');
			let imported = false;
			requireAppRuntime(Config).moduleLoader = {
				importModule: async <T = unknown>() => {
					imported = true;
					return {} as T;
				},
				importSourceModule: rejectSourceImport,
			} satisfies AppModuleLoaderContract;
			const { emit } = await subscribe();

			await emit('change', pageFilePath);

			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(pageFilePath)], {
				broadcast: true,
			});
			expect(imported).toBe(false);
			expect(Bridge.reload).not.toHaveBeenCalled();
		});

		test('marks the results of a change dirty before the browser hears of it, so a refetch renders the edit', async () => {
			const pageFilePath = path.join(Config.absolutePaths.pagesDir, 'contact.tsx');
			const order: string[] = [];
			const invalidation = getDevelopmentInvalidationService(Config);
			const applyDevFileChanges = invalidation.applyDevFileChanges.bind(invalidation);
			vi.spyOn(invalidation, 'applyDevFileChanges').mockImplementation(async (...args) => {
				order.push('invalidated');
				return applyDevFileChanges(...args);
			});
			vi.mocked(HmrManager.handleFileChanges).mockImplementation(async () => {
				order.push('broadcast');
			});
			const { emit } = await subscribe();

			await emit('change', pageFilePath);

			expect(order).toEqual(['invalidated', 'broadcast']);
		});

		test('should await route refresh before broadcasting a browser update', async () => {
			const pageFilePath = path.join(Config.absolutePaths.pagesDir, 'contact.tsx');
			let releaseRefresh!: () => void;
			const refreshGate = new Promise<void>((resolve) => {
				releaseRefresh = resolve;
			});
			const asyncRefreshCallback = vi.fn(async () => {
				await refreshGate;
			});
			const { emit } = await subscribe({ refreshRouterRoutesCallback: asyncRefreshCallback });

			const pendingChange = emit('add', pageFilePath);
			await vi.waitFor(() => {
				expect(asyncRefreshCallback).toHaveBeenCalledTimes(1);
			});
			expect(Bridge.reload).not.toHaveBeenCalled();
			expect(HmrManager.handleFileChanges).not.toHaveBeenCalled();

			releaseRefresh();
			await pendingChange;

			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(pageFilePath)], {
				broadcast: true,
			});
			expect(Bridge.reload).not.toHaveBeenCalled();
		});

		test('notifies the remaining processors and the browser when one processor fails', async () => {
			const failure = new Error('stylesheet rebuild failed');
			const failingOnChanges = vi.fn(async () => {
				throw failure;
			});
			const onChanges = vi.fn(async () => {});
			const watchConfig = (handler: typeof onChanges) => ({
				getWatchConfig: vi.fn(() => ({
					paths: [path.resolve('/test/project/src')],
					extensions: ['.tsx'],
					onChanges: handler,
				})),
				getAssetCapabilities: vi.fn(() => []),
			});
			Config.processors.set('failing', { name: 'failing', ...watchConfig(failingOnChanges) } as never);
			Config.processors.set('working', { name: 'working', ...watchConfig(onChanges) } as never);
			const errorLog = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
			const includeFilePath = path.join(Config.absolutePaths.includesDir, 'seo.kita.tsx');
			const { emit } = await subscribe();

			await emit('change', includeFilePath);

			expect(failingOnChanges).toHaveBeenCalledOnce();
			expect(onChanges).toHaveBeenCalledOnce();
			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(includeFilePath)], {
				broadcast: true,
			});
			expect(Bridge.reload).not.toHaveBeenCalled();
			expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('failing'));
			expect(HmrManager.broadcast).toHaveBeenCalledWith({ type: 'error', message: failure.message });
		});

		test('sends what a Processor sends to the bridge once the inputs of its plugins are marked stale, in the order it sent them', async () => {
			const sent: string[] = [];
			vi.mocked(HmrManager.markPluginModulesStale).mockImplementation(() => void sent.push('stale'));
			vi.mocked(Bridge.update).mockImplementation((modulePath) => void sent.push(`update ${modulePath}`));
			vi.mocked(Bridge.reload).mockImplementation(() => void sent.push('reload'));
			const runtime = requireAppRuntime(Config);
			runtime.build!.buildManifest = {
				...runtime.build!.buildManifest,
				processorPlugins: new Map([['posts', ['posts-plugin']]]),
			};
			Config.processors.set('posts', {
				name: 'posts',
				getWatchConfig: () => ({
					paths: [],
					extensions: ['.md'],
					onChanges: async ({ bridge }: { bridge: IClientBridge }) => {
						bridge.update('/assets/__eco_dev__/posts.js');
						bridge.reload();
					},
				}),
			} as never);
			const { emit } = await subscribe();

			await emit('change', path.join(Config.absolutePaths.srcDir, 'post.md'));

			expect(sent).toEqual(['stale', 'update /assets/__eco_dev__/posts.js', 'reload']);
		});

		test('discards the update a Processor sent before it failed, and reports the failure', async () => {
			vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
			Config.processors.set('posts', {
				name: 'posts',
				getWatchConfig: () => ({
					paths: [],
					extensions: ['.md'],
					onChanges: async ({ bridge }: { bridge: IClientBridge }) => {
						bridge.update('/assets/__eco_dev__/posts.js');
						throw new Error('rebuild failed');
					},
				}),
			} as never);
			const { emit } = await subscribe();

			await emit('change', path.join(Config.absolutePaths.srcDir, 'post.md'));

			expect(Bridge.update).not.toHaveBeenCalled();
			expect(HmrManager.markPluginModulesStale).not.toHaveBeenCalled();
			expect(HmrManager.broadcast).toHaveBeenCalledWith({ type: 'error', message: 'rebuild failed' });
		});

		test('should send every HMR-eligible edit in one batch to HMR strategies', async () => {
			const onChanges = vi.fn(async () => {});
			Config.processors.set('css', stylesheetProcessor(onChanges));
			const firstFilePath = path.join(Config.absolutePaths.srcDir, 'components', 'Button.tsx');
			const secondFilePath = path.join(Config.absolutePaths.srcDir, 'components', 'Card.tsx');
			const { emit } = await subscribe({ changeDebounceMs: 20 });

			await Promise.all([emit('change', firstFilePath), emit('change', secondFilePath)]);

			expect(onChanges).toHaveBeenCalledWith({
				created: [],
				changed: [path.resolve(firstFilePath), path.resolve(secondFilePath)],
				deleted: [],
				bridge: expect.anything(),
			});
			expect(HmrManager.handleFileChanges).toHaveBeenCalledOnce();
			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith(
				[path.resolve(firstFilePath), path.resolve(secondFilePath)],
				{ broadcast: true },
			);
			expect(Bridge.reload).not.toHaveBeenCalled();
		});

		test('should coalesce duplicate save events for the same page within the debounce window', async () => {
			vi.useFakeTimers();
			const { emit } = await subscribe({ changeDebounceMs: 150 });
			const pageFilePath = path.join(Config.absolutePaths.pagesDir, 'contact.tsx');

			void emit('change', pageFilePath);
			void emit('change', pageFilePath);
			await vi.runAllTimersAsync();

			expect(HmrManager.handleFileChanges).toHaveBeenCalledOnce();
			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(pageFilePath)], {
				broadcast: true,
			});
			expect(Bridge.reload).not.toHaveBeenCalled();
			expect(RefreshCallback).toHaveBeenCalledTimes(1);
		});

		test('applies fifty page edits in one debounce window with one invalidation and one browser update', async () => {
			vi.useFakeTimers();
			const { emit } = await subscribe({ changeDebounceMs: 150 });
			const graph = stubDevServerGraph(Config);

			for (let index = 0; index < 50; index += 1) {
				void emit('change', path.join(Config.absolutePaths.pagesDir, `page-${index}.tsx`));
			}
			await vi.runAllTimersAsync();

			expect(graph.markDirty).toHaveBeenCalledOnce();
			expect(HmrManager.handleFileChanges).toHaveBeenCalledOnce();
			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith(
				Array.from({ length: 50 }, (_, index) =>
					path.resolve(Config.absolutePaths.pagesDir, `page-${index}.tsx`),
				),
				{ broadcast: true },
			);
			expect(Bridge.reload).not.toHaveBeenCalled();
			expect(RefreshCallback).toHaveBeenCalledTimes(1);
		});

		test('refreshes routes and reloads once when a page is created and another is deleted in the same batch', async () => {
			vi.useFakeTimers();
			const { emit } = await subscribe({ changeDebounceMs: 150 });

			void emit('add', path.join(Config.absolutePaths.pagesDir, 'created.tsx'));
			void emit('unlink', path.join(Config.absolutePaths.pagesDir, 'deleted.tsx'));
			await vi.runAllTimersAsync();

			expect(RefreshCallback).toHaveBeenCalledTimes(1);
			expect(HmrManager.handleFileChanges).toHaveBeenCalledOnce();
			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith(
				[
					path.resolve(Config.absolutePaths.pagesDir, 'created.tsx'),
					path.resolve(Config.absolutePaths.pagesDir, 'deleted.tsx'),
				],
				{ broadcast: false },
			);
			expect(Bridge.reload).toHaveBeenCalledOnce();
		});

		test('reports a route refresh error to the browser after the rest of the batch, and keeps handling later events', async () => {
			RefreshCallback.mockRejectedValueOnce(new Error('HMR error'));
			const { emit } = await subscribe();
			const filePath = path.join(Config.absolutePaths.pagesDir, 'about.tsx');

			await emit('change', filePath);

			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(filePath)], { broadcast: true });
			expect(HmrManager.broadcast).toHaveBeenCalledTimes(1);
			expect(HmrManager.broadcast).toHaveBeenCalledWith({ type: 'error', message: 'HMR error' });
			expect(Bridge.error).not.toHaveBeenCalled();

			vi.mocked(HmrManager.handleFileChanges).mockClear();
			await emit('change', filePath);

			expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(filePath)], { broadcast: true });
		});
	});

	describe('watch subscriptions', () => {
		test('watches the source tree, Processor paths, and runtime restart files', async () => {
			Config.processors.set('css', {
				getWatchConfig: vi.fn(() => ({
					paths: [path.resolve('/test/project/custom-watch')],
					extensions: ['.css'],
				})),
			} as never);

			const { watch } = await subscribe();

			const [watchedPaths, watchOptions] = watch.mock.calls[0] ?? [];
			expect(watchOptions).toEqual(
				expect.objectContaining({
					ignored: expect.any(Function),
					onChange: expect.any(Function),
					onError: expect.any(Function),
				}),
			);
			expect(watchedPaths).toEqual(
				expect.arrayContaining([
					Config.absolutePaths.srcDir,
					path.resolve('/test/project/custom-watch'),
					Config.absolutePaths.config,
				]),
			);
			for (const sourceDir of [
				Config.absolutePaths.pagesDir,
				Config.absolutePaths.includesDir,
				Config.absolutePaths.publicDir,
			]) {
				expect(watchedPaths).not.toContain(sourceDir);
			}
		});

		test('logs what a Processor onError throws and still tells the next Processor', async () => {
			const onError = vi.fn();
			const throwing = () => {
				throw new Error('hook failed');
			};
			Config.processors.set('throwing', { getWatchConfig: () => ({ paths: [], onError: throwing }) } as never);
			Config.processors.set('next', { getWatchConfig: () => ({ paths: [], onError }) } as never);
			const { watch } = await subscribe();
			const watchError = new Error('watch failed');

			expect(() => watch.mock.calls[0]?.[1].onError(watchError)).not.toThrow();

			expect(onError).toHaveBeenCalledWith(watchError);
		});

		test('watches a configured source directory that resolves outside srcDir', async () => {
			const outsidePublicDir = path.resolve('/test/project/public');
			Config.absolutePaths.publicDir = outsidePublicDir;
			vi.spyOn(fileSystem, 'exists').mockImplementation((targetPath) => String(targetPath) === outsidePublicDir);

			const { watch } = await subscribe();

			expect(watch.mock.calls[0]?.[0]).toContain(outsidePublicDir);
		});

		test('watches recorded paths outside srcDir directly and leaves source inputs to the srcDir watch', async () => {
			const sourceInput = path.join(Config.absolutePaths.srcDir, 'lib/posts.ts');
			const externalInput = path.join(Config.rootDir, '../shared/data/posts.json');
			const buildInputIndex = requireBuildRuntime(Config).buildInputIndex;
			buildInputIndex.recordWatchPath(sourceInput);
			buildInputIndex.recordWatchPath(externalInput);

			const { watch } = await subscribe();

			const watchedPaths = watch.mock.calls[0]?.[0] ?? [];
			expect(watchedPaths).toContain(Config.absolutePaths.srcDir);
			expect(watchedPaths).toContain(externalInput);
			expect(watchedPaths).not.toContain(sourceInput);
		});

		test('opens a filesystem subscription for a build input recorded after startup', async () => {
			const lateInput = path.join(Config.rootDir, '../shared/data/posts.json');
			const buildInputIndex = requireBuildRuntime(Config).buildInputIndex;
			const { watch, handles } = await subscribe();

			buildInputIndex.recordWatchPath(lateInput);

			expect(watch).toHaveBeenCalledTimes(1);
			expect(handles[0]?.add).toHaveBeenCalledWith([path.resolve(lateInput)], undefined);
		});

		test('requests one runtime restart when the filesystem cannot identify a changed path', async () => {
			const restart = vi.fn(async (_filePath: string) => {});
			const { emit } = await subscribe({ onRestartRequest: restart });

			await emit('rescan', Config.absolutePaths.srcDir);

			await vi.waitFor(() => expect(restart).toHaveBeenCalledWith(Config.absolutePaths.srcDir));
		});

		test('waits for filesystem subscriptions to be ready before startup completes', async () => {
			const fake = installFakeFileSystemWatch({ ready: 'manual' });
			const watcher = new ProjectWatcher({
				config: Config,
				refreshRouterRoutesCallback: RefreshCallback,
				hmrManager: HmrManager,
				bridge: Bridge,
			});
			let completed = false;
			const subscription = watcher.createWatcherSubscription().then((result) => {
				completed = true;
				return result;
			});
			await Promise.resolve();
			expect(completed).toBe(false);

			await fake.emit('ready');

			expect(await subscription).toBe(fake.handle);
			await watcher.close();
		});

		test.each(['fresh', 'preserved'])(
			'processes a new source file with %s timestamps immediately after subscription',
			async (timestamps) => {
				const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-watch-create-'))));
				try {
					mkdirSync(path.join(root, 'src/components'), { recursive: true });
					Config = await finalizeEcoPagesConfig({ rootDir: root, integrations: [] });
					const graph = stubDevServerGraph(Config);
					const { emit } = await subscribe();
					const componentFile = path.join(root, 'src/components/new-widget.tsx');
					writeFileSync(componentFile, 'export default function Widget() { return null; }\n');
					if (timestamps === 'preserved') {
						const past = new Date(Date.now() - 60_000);
						utimesSync(componentFile, past, past);
					}

					await emit('add', componentFile);

					expect(graph.markDirty).toHaveBeenCalledExactlyOnceWith([path.resolve(componentFile)]);
					expect(HmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(componentFile)], {
						broadcast: true,
					});
					expect(Bridge.reload).not.toHaveBeenCalled();
				} finally {
					rmSync(root, { recursive: true, force: true });
				}
			},
		);

		test('watches every supported dotenv path before the files exist', async () => {
			const { watch } = await subscribe();

			expect(watch).toHaveBeenCalledWith(
				expect.arrayContaining([
					path.join(Config.rootDir, '.env'),
					path.join(Config.rootDir, '.env.local'),
					path.join(Config.rootDir, '.env.test'),
					path.join(Config.rootDir, '.env.test.local'),
				]),
				expect.any(Object),
			);
		});

		test.each([
			[path.resolve('/test/project'), 'content/**/*.md', path.resolve('/test/project/content')],
			[path.resolve('/test/project'), '**/*.config.ts', path.resolve('/test/project')],
			[path.resolve('/test/project'), '../shared/**/*.ts', path.resolve('/test/shared')],
			[path.resolve('/home/me/[client]/site'), 'content/**/*.md', path.resolve('/home/me/[client]/site/content')],
		])(
			'watches the static base directory of the %s root %s glob before it exists',
			async (rootDir, pattern, base) => {
				Config = await createMockConfig(rootDir);
				Config.additionalWatchPaths = [pattern];
				vi.spyOn(fileSystem, 'exists').mockReturnValue(false);

				const { watch } = await subscribe();

				const watchedPaths = [watch.mock.calls[0]?.[0] ?? []].flat();
				expect(watchedPaths).toContain(base);
				expect(watchedPaths.filter((watchedPath) => watchedPath.includes('*'))).toEqual([]);
			},
		);

		test('warns when an additionalWatchPaths glob watches the filesystem root', async () => {
			Config.additionalWatchPaths = ['/**/*.md'];
			const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

			await subscribe();

			expect(warn).toHaveBeenCalledWith(expect.stringContaining('"/**/*.md" watches the filesystem root'));
		});

		test('ignores files reached only through a glob base unless they match the glob', async () => {
			Config.additionalWatchPaths = ['**/*.config.ts'];
			vi.spyOn(fileSystem, 'exists').mockImplementation(
				(targetPath) => String(targetPath) === Config.absolutePaths.srcDir,
			);

			const { watch } = await subscribe();

			const ignored = watch.mock.calls[0]?.[1]?.ignored as NonNullable<WatchOptions['ignored']>;
			const file: FileStats = { isFile: true, isDirectory: false, isSymbolicLink: false, size: 0, mtimeMs: 0 };
			const directory: FileStats = {
				isFile: false,
				isDirectory: true,
				isSymbolicLink: false,
				size: 0,
				mtimeMs: 0,
			};
			expect(ignored(path.resolve('/test/project/README.md'))).toBe(false);
			expect(ignored(path.resolve('/test/project/README.md'), file)).toBe(true);
			expect(ignored(path.resolve('/test/project/docs'), directory)).toBe(false);
			expect(ignored(path.resolve('/test/project/.cache'), directory)).toBe(true);
			expect(ignored(path.resolve('/test/project/vite.config.ts'), file)).toBe(false);
			expect(ignored(path.join(Config.absolutePaths.srcDir, 'components', 'Button.tsx'), file)).toBe(false);
		});

		test('ignores node_modules, .git, workDir, and distDir via a path predicate (filesystem watcher uses path predicates)', async () => {
			vi.spyOn(fileSystem, 'exists').mockImplementation(
				(targetPath) => String(targetPath) === Config.absolutePaths.srcDir,
			);

			const { watch } = await subscribe();

			const ignored = watch.mock.calls[0]?.[1]?.ignored as (watchedPath: string) => boolean;
			expect(ignored(path.join(Config.absolutePaths.srcDir, 'node_modules', 'react', 'index.js'))).toBe(true);
			expect(ignored(path.join(Config.absolutePaths.srcDir, 'components', 'Button.tsx'))).toBe(false);
		});

		test('starts only one filesystem subscription when watcher subscription is requested twice', async () => {
			const { watcher, watch, handles } = await subscribe();

			await watcher.createWatcherSubscription();

			expect(watch).toHaveBeenCalledTimes(1);
			expect(handles).toHaveLength(1);
		});
	});
});
