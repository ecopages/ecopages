import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import os from 'node:os';
import { ProjectWatcher } from './project-watcher';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { startHmrManager } from '../adapters/shared/hmr/hmr-manager.test-helpers.ts';
import type { EcoPagesAppConfig } from '../config/internal-types';
import { Processor, type ProcessorWatchConfig } from '../plugins/processor.ts';
import { TYPES_ENTRY_PATH } from '../plugins/types-entry.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import {
	createMockHmrManager,
	createMockBridge,
	installFakeFileSystemWatch,
	subscribeWithFakeFileSystemWatch,
} from './project-watcher.test-helpers';

/**
 * Longest a test waits for the watcher to report a change.
 *
 * @remarks
 * A native event that the platform dropped is reported by the next safety rescan, which can be a few seconds away.
 */
const EVENT_DEADLINE_MS = 10_000;

let testRoot: string;

const writeTestFile = (filePath: string, content: string): void => {
	const dir = path.dirname(filePath);
	if (!existsSync(dir)) {
		mkdirSync(dir, { recursive: true });
	}
	writeFileSync(filePath, content, 'utf-8');
};

const createIntegrationConfig = async (testId: string): Promise<EcoPagesAppConfig> => {
	const rootDir = path.join(testRoot, testId);
	return await finalizeEcoPagesConfig({ rootDir });
};

describe('ProjectWatcher - Integration Tests', () => {
	const startWatcherWithFakeFileEvents = (
		config: EcoPagesAppConfig,
		bridge = createMockBridge(),
		hmrManager = createMockHmrManager(),
	) =>
		subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager,
			bridge,
			changeDebounceMs: 0,
		}).then(({ emit }) => ({ emit, bridge, hmrManager }));

	beforeEach(() => {
		testRoot = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-integration-test-')));
	});

	afterEach(() => {
		rmSync(testRoot, { recursive: true, force: true });
		vi.restoreAllMocks();
	});

	describe('Recursive source subscription', () => {
		test('watches files added under nested srcDir directories', async () => {
			const testId = 'nested-source-files';
			const config = await createIntegrationConfig(testId);
			const sourceDirectory = path.join(config.absolutePaths.srcDir, 'lib');
			mkdirSync(sourceDirectory, { recursive: true });
			const watchEvents: Array<{ kind: 'created' | 'changed'; path: string }> = [];
			const watchConfig: ProcessorWatchConfig = {
				paths: [],
				extensions: ['.ts'],
				onChanges: async ({ created, changed }) => {
					for (const changedPath of created) {
						watchEvents.push({ kind: 'created', path: changedPath });
					}
					for (const changedPath of changed) {
						watchEvents.push({ kind: 'changed', path: changedPath });
					}
				},
			};
			config.processors.set('startup-watch-test', { getWatchConfig: () => watchConfig } as never);
			const hmrManager = createMockHmrManager();
			const bridge = createMockBridge();
			const restart = vi.fn(async () => {});
			const watcher = new ProjectWatcher({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager,
				bridge,
				onRestartRequest: restart,
				changeDebounceMs: 0,
			});
			const newFile = path.join(sourceDirectory, 'new-post.ts');

			try {
				await watcher.createWatcherSubscription();
				expect(watchEvents).toEqual([]);
				writeTestFile(newFile, 'export const newPost = {};\n');
				await vi.waitFor(() => expect(watchEvents.length > 0 || restart.mock.calls.length > 0).toBe(true), {
					timeout: EVENT_DEADLINE_MS,
				});
				if (watchEvents.length > 0)
					expect(watchEvents).toEqual([{ kind: 'created', path: path.resolve(newFile) }]);
				if (restart.mock.calls.length > 0)
					expect(restart).toHaveBeenCalledWith(path.resolve(config.absolutePaths.srcDir));
			} finally {
				await watcher.close();
			}

			if (watchEvents.length > 0)
				expect(hmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(newFile)], { broadcast: true });
			expect(bridge.reload).not.toHaveBeenCalled();
		}, 30_000);
	});

	describe('Edits saved before the subscription indexes the project', () => {
		test('reports a source file modified since changesSince once it is indexed', async () => {
			const config = await createIntegrationConfig('changes-since');
			const sourceFile = path.join(config.absolutePaths.srcDir, 'lib', 'saved-early.ts');
			const changesSince = Date.now() - 1_000;
			writeTestFile(sourceFile, 'export const savedEarly = 1;\n');
			const hmrManager = createMockHmrManager();
			const watcher = new ProjectWatcher({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager,
				bridge: createMockBridge(),
				onRestartRequest: vi.fn(async () => {}),
				changeDebounceMs: 0,
				changesSince,
			});

			try {
				await watcher.createWatcherSubscription();
				await vi.waitFor(
					() =>
						expect(hmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(sourceFile)], {
							broadcast: true,
						}),
					{ timeout: EVENT_DEADLINE_MS },
				);
			} finally {
				await watcher.close();
			}
		}, 30_000);
	});

	describe('Public Directory File Operations', () => {
		test('copies a file added to the public directory', async () => {
			const config = await createIntegrationConfig('public-file-add');
			const { emit } = await startWatcherWithFakeFileEvents(config);
			const sourceFile = path.join(config.absolutePaths.publicDir, 'favicon.ico');
			const destFile = path.join(config.absolutePaths.distDir, 'favicon.ico');

			writeTestFile(sourceFile, 'fake-icon-data');
			await emit('add', sourceFile);

			await vi.waitFor(() => expect(readFileSync(destFile, 'utf-8')).toBe('fake-icon-data'));
		});

		test('copies a file into the matching subdirectory in dist', async () => {
			const config = await createIntegrationConfig('public-subdir-add');
			const { emit } = await startWatcherWithFakeFileEvents(config);
			const sourceFile = path.join(config.absolutePaths.publicDir, 'images', 'logo.png');
			const destFile = path.join(config.absolutePaths.distDir, 'images', 'logo.png');

			writeTestFile(sourceFile, 'fake-png-data');
			await emit('add', sourceFile);

			await vi.waitFor(() => expect(readFileSync(destFile, 'utf-8')).toBe('fake-png-data'));
		});

		test('updates the dist copy when a public file changes', async () => {
			const config = await createIntegrationConfig('public-file-update');
			const { emit } = await startWatcherWithFakeFileEvents(config);
			const sourceFile = path.join(config.absolutePaths.publicDir, 'robots.txt');
			const destFile = path.join(config.absolutePaths.distDir, 'robots.txt');

			writeTestFile(sourceFile, 'User-agent: *\nDisallow: /');
			await emit('add', sourceFile);
			await vi.waitFor(() => expect(readFileSync(destFile, 'utf-8')).toBe('User-agent: *\nDisallow: /'));

			writeTestFile(sourceFile, 'User-agent: *\nAllow: /');
			await emit('change', sourceFile);
			await vi.waitFor(() => expect(readFileSync(destFile, 'utf-8')).toBe('User-agent: *\nAllow: /'));
		});

		test('copies a file from a deeply nested public directory', async () => {
			const config = await createIntegrationConfig('public-deep-nesting');
			const { emit } = await startWatcherWithFakeFileEvents(config);
			const sourceFile = path.join(config.absolutePaths.publicDir, 'assets', 'fonts', 'woff2', 'font.woff2');
			const destFile = path.join(config.absolutePaths.distDir, 'assets', 'fonts', 'woff2', 'font.woff2');

			writeTestFile(sourceFile, 'fake-font-binary-data');
			await emit('add', sourceFile);

			await vi.waitFor(() => expect(readFileSync(destFile, 'utf-8')).toBe('fake-font-binary-data'));
		});

		test('reloads the browser after a public file is copied', async () => {
			const config = await createIntegrationConfig('public-reload-trigger');
			const { emit, bridge } = await startWatcherWithFakeFileEvents(config);
			const sourceFile = path.join(config.absolutePaths.publicDir, 'manifest.json');

			writeTestFile(sourceFile, '{"name":"test"}');
			await emit('add', sourceFile);

			await vi.waitFor(() => expect(bridge.reload).toHaveBeenCalledOnce());
			expect(existsSync(path.join(config.absolutePaths.distDir, 'manifest.json'))).toBe(true);
		});

		test.each([
			['nested', 'images/logo.png'],
			['top-level', 'robots.txt'],
		])(
			'removes the dist copy and reloads the browser when a %s public file is deleted',
			async (_name, relativePath) => {
				const config = await createIntegrationConfig(`public-delete-${relativePath.replace(/\W/g, '-')}`);
				const { emit, bridge } = await startWatcherWithFakeFileEvents(config);
				const sourceFile = path.join(config.absolutePaths.publicDir, relativePath);
				const destFile = path.join(config.absolutePaths.distDir, relativePath);

				writeTestFile(sourceFile, 'data');
				await emit('add', sourceFile);
				await vi.waitFor(() => expect(existsSync(destFile)).toBe(true));
				vi.mocked(bridge.reload).mockClear();

				rmSync(sourceFile);
				await emit('unlink', sourceFile);

				await vi.waitFor(() => expect(bridge.reload).toHaveBeenCalledOnce());
				expect(existsSync(destFile)).toBe(false);
			},
		);

		test('copies nothing for a public file that no longer exists', async () => {
			const config = await createIntegrationConfig('public-copy-missing');
			const { emit, bridge } = await startWatcherWithFakeFileEvents(config);
			const missingFile = path.join(config.absolutePaths.publicDir, 'does-not-exist.txt');

			await emit('change', missingFile);

			await vi.waitFor(() => expect(bridge.reload).toHaveBeenCalledOnce());
			expect(existsSync(path.join(config.absolutePaths.distDir, 'does-not-exist.txt'))).toBe(false);
		});
	});

	describe('File Change Detection Integration', () => {
		test('writes the types a Processor declares from a changed file into the types entry', async () => {
			const names: string[] = [];
			class DeclaringNames extends Processor {
				override async setup(): Promise<void> {}
				override appTypes() {
					return { declarations: `declare module 'app:names' { export type Name = '${names.join()}'; }` };
				}
			}
			const config = await createIntegrationConfig('types-entry');
			const processor = new DeclaringNames({
				name: 'names',
				watch: {
					paths: [],
					extensions: ['.names'],
					onChanges: async ({ created }) => void names.push(...created.map((file) => path.basename(file))),
				},
			});
			config.processors.set(processor.name, processor);
			const { emit } = await startWatcherWithFakeFileEvents(config);

			const file = path.join(config.absolutePaths.srcDir, 'first.names');
			writeTestFile(file, '');
			await emit('add', file);

			const entry = path.join(config.rootDir, TYPES_ENTRY_PATH);
			await vi.waitFor(() => expect(readFileSync(entry, 'utf8')).toContain(`type Name = 'first.names'`));
		});

		test('notifies a processor once with created and changed paths in the debounce window', async () => {
			const testId = 'processor-watch-batch';
			const config = await createIntegrationConfig(testId);
			const hmrManager = createMockHmrManager();
			const bridge = createMockBridge();
			const onChanges = vi.fn(async () => {});
			config.processors.set('batch-test', {
				getWatchConfig: () => ({
					paths: [],
					extensions: ['.css', '.tsx'],
					onChanges,
				}),
			} as never);
			const { emit } = await subscribeWithFakeFileSystemWatch({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager,
				bridge,
				changeDebounceMs: 40,
			});

			const createdPath = path.join(config.absolutePaths.srcDir, 'created.css');
			const changedPath = path.join(config.absolutePaths.srcDir, 'changed.tsx');
			const deletedPath = path.join(config.absolutePaths.srcDir, 'deleted.css');
			const ignoredPath = path.join(config.absolutePaths.srcDir, 'ignored.mdx');
			writeTestFile(changedPath, 'export const Changed = () => 0;');
			writeTestFile(deletedPath, '.deleted { color: red; }');
			writeTestFile(ignoredPath, '# Before');
			writeTestFile(createdPath, '.created { color: red; }');
			writeTestFile(changedPath, 'export const Changed = () => 1;');
			writeTestFile(ignoredPath, '# After');
			rmSync(deletedPath);

			await Promise.all([
				emit('add', createdPath),
				emit('change', changedPath),
				emit('change', ignoredPath),
				emit('unlink', deletedPath),
			]);

			expect(onChanges).toHaveBeenCalledTimes(1);
			expect(onChanges).toHaveBeenCalledWith({
				created: [path.resolve(createdPath)],
				changed: [path.resolve(changedPath)],
				deleted: [path.resolve(deletedPath)],
				bridge: expect.anything(),
			});
		});

		test('sends a Processor update at the URL its data change gives the module, and the module serves the new data', async () => {
			const config = await createIntegrationConfig('processor-update-url');
			const srcDir = config.absolutePaths.srcDir;
			const generatedPath = path.join(testRoot, 'processor-update-url', '.eco', 'posts.ts');
			const postsPath = path.join(srcDir, 'posts.ts');
			writeTestFile(
				path.join(srcDir, 'page.ts'),
				"import { entries } from './posts.ts';\nexport const page = entries;\n",
			);
			writeTestFile(postsPath, "export { entries } from 'virtual:posts';");
			writeTestFile(generatedPath, 'export const entries = ["first-post"];');
			const { manager, broadcasts } = startHmrManager(config, 1);
			manager.registerDevTransformContributor({
				ownsModule: () => true,
				getModulePlugins: async () => [
					{
						name: 'posts-plugin',
						setup(build) {
							build.onResolve({ filter: /^virtual:posts$/ }, () => ({ path: generatedPath }));
						},
					},
				],
			});
			const { outputUrl } = await manager.registerScriptEntrypoint(postsPath);
			const read = async (url: string) =>
				(await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`)))!;
			await read(outputUrl);
			const runtime = requireAppRuntime(config);
			runtime.build!.buildManifest = {
				...runtime.build!.buildManifest,
				processorPlugins: new Map([['posts', ['posts-plugin']]]),
			};
			config.processors.set('posts', {
				name: 'posts',
				canProcessAsset: () => false,
				getWatchConfig: () => ({
					paths: [],
					extensions: ['.md'],
					onChanges: async ({ bridge }: { bridge: { update(path: string): void } }) => {
						writeTestFile(generatedPath, 'export const entries = ["first-post", "created-post"];');
						bridge.update(outputUrl);
					},
				}),
			} as never);
			const { emit } = await subscribeWithFakeFileSystemWatch({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager: manager,
				bridge: manager.clientBridge,
				changeDebounceMs: 0,
			});
			const importedUrl = async () => {
				const page = await read('/assets/__eco_dev__/page.ts');
				const code = await page.text();
				return /["']([^"']*posts\.ts\?v=[^"']+)["']/.exec(code)?.[1] ?? `${page.status}: ${code}`;
			};
			const before = await importedUrl();

			await emit('change', path.join(srcDir, 'post.md'));
			await manager.flushBroadcasts();

			const update = broadcasts.find((event) => event.type === 'update');
			expect(update?.moduleUrl).toBeDefined();
			expect(await importedUrl()).not.toBe(before);
			expect(await importedUrl()).toContain(update!.moduleUrl!);
			expect(await (await read(update!.moduleUrl!)).text()).toContain('created-post');
		});

		test('flushes a sustained stream at the maximum debounce wait', async () => {
			const testId = 'processor-watch-max-wait';
			const config = await createIntegrationConfig(testId);
			vi.useFakeTimers();
			const bridge = createMockBridge();
			const onChanges = vi.fn(async () => {});
			config.processors.set('max-wait-test', {
				getWatchConfig: () => ({ paths: [], extensions: ['.tsx'], onChanges }),
			} as never);
			const { emit } = await subscribeWithFakeFileSystemWatch({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager: createMockHmrManager(),
				bridge,
				changeDebounceMs: 150,
			});
			const changedPaths = Array.from({ length: 10 }, (_, index) =>
				path.join(config.absolutePaths.srcDir, `page-${index}.tsx`),
			);

			try {
				for (const changedPath of changedPaths) {
					void emit('change', changedPath);
					await vi.advanceTimersByTimeAsync(100);
				}

				expect(onChanges).toHaveBeenCalledTimes(1);
				expect(onChanges).toHaveBeenCalledWith({
					created: [],
					changed: changedPaths.map((changedPath) => path.resolve(changedPath)),
					deleted: [],
					bridge: expect.anything(),
				});

				const nextChangedPath = path.join(config.absolutePaths.srcDir, 'next.tsx');
				void emit('change', nextChangedPath);
				await vi.advanceTimersByTimeAsync(149);
				expect(onChanges).toHaveBeenCalledTimes(1);
				await vi.advanceTimersByTimeAsync(1);
				expect(onChanges).toHaveBeenCalledTimes(2);
			} finally {
				vi.useRealTimers();
			}
		});

		test('keeps events after a scheduled flush in the next batch while earlier work is queued', async () => {
			const testId = 'processor-watch-queued-max-wait';
			const config = await createIntegrationConfig(testId);
			vi.useFakeTimers();
			const batches: string[][] = [];
			let releaseFirstBatch: () => void = () => {};
			const firstBatchGate = new Promise<void>((resolve) => {
				releaseFirstBatch = resolve;
			});
			let notifyFirstBatchStarted: () => void = () => {};
			const firstBatchStarted = new Promise<void>((resolve) => {
				notifyFirstBatchStarted = resolve;
			});
			let notifyLateBatchProcessed: () => void = () => {};
			const lateBatchProcessed = new Promise<void>((resolve) => {
				notifyLateBatchProcessed = resolve;
			});
			const latePath = path.join(config.absolutePaths.srcDir, 'late.tsx');
			const onChanges = vi.fn(async ({ changed }: { changed: string[] }) => {
				batches.push([...changed]);
				if (batches.length === 1) {
					notifyFirstBatchStarted();
					await firstBatchGate;
				}
				if (changed.includes(path.resolve(latePath))) {
					notifyLateBatchProcessed();
				}
			});
			config.processors.set('queued-max-wait-test', {
				getWatchConfig: () => ({ paths: [], extensions: ['.tsx'], onChanges }),
			} as never);
			const { emit } = await subscribeWithFakeFileSystemWatch({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager: createMockHmrManager(),
				bridge: createMockBridge(),
				changeDebounceMs: 150,
			});
			const firstPath = path.join(config.absolutePaths.srcDir, 'first.tsx');
			const queuedPath = path.join(config.absolutePaths.srcDir, 'queued.tsx');

			try {
				void emit('change', firstPath);
				await vi.advanceTimersByTimeAsync(150);
				await firstBatchStarted;

				void emit('change', queuedPath);
				for (let index = 0; index < 9; index += 1) {
					await vi.advanceTimersByTimeAsync(100);
					void emit('change', queuedPath);
				}
				await vi.advanceTimersByTimeAsync(100);

				void emit('change', latePath);
				await vi.advanceTimersByTimeAsync(150);
				releaseFirstBatch();
				await lateBatchProcessed;

				expect(batches).toEqual([
					[path.resolve(firstPath)],
					[path.resolve(queuedPath)],
					[path.resolve(latePath)],
				]);
			} finally {
				releaseFirstBatch();
				vi.useRealTimers();
			}
		});

		test('drops a queued restart batch when the watcher closes before processing starts', async () => {
			const testId = 'processor-watch-close-queued-restart';
			const config = await createIntegrationConfig(testId);
			vi.useFakeTimers();
			let releaseFirstBatch: () => void = () => {};
			const firstBatchGate = new Promise<void>((resolve) => {
				releaseFirstBatch = resolve;
			});
			let notifyFirstBatchStarted: () => void = () => {};
			const firstBatchStarted = new Promise<void>((resolve) => {
				notifyFirstBatchStarted = resolve;
			});
			const onChanges = vi.fn(async () => {
				notifyFirstBatchStarted();
				await firstBatchGate;
			});
			config.processors.set('close-queued-restart-test', {
				getWatchConfig: () => ({ paths: [], extensions: ['.tsx'], onChanges }),
			} as never);
			const onRestartRequest = vi.fn(async () => {});
			const { emit, watcher } = await subscribeWithFakeFileSystemWatch({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager: createMockHmrManager(),
				bridge: createMockBridge(),
				changeDebounceMs: 150,
				onRestartRequest,
			});
			const firstPath = path.join(config.absolutePaths.srcDir, 'first.tsx');

			try {
				void emit('change', firstPath);
				await vi.advanceTimersByTimeAsync(150);
				await firstBatchStarted;

				void emit('change', config.absolutePaths.config);
				await vi.advanceTimersByTimeAsync(150);

				const closePromise = watcher.close();
				releaseFirstBatch();
				await closePromise;
				await vi.advanceTimersByTimeAsync(0);

				expect(onRestartRequest).not.toHaveBeenCalled();
			} finally {
				releaseFirstBatch();
				vi.useRealTimers();
			}
		});

		test('fails watcher startup when the filesystem subscription never becomes ready', async () => {
			const testId = 'watcher-ready-timeout';
			const config = await createIntegrationConfig(testId);
			vi.useFakeTimers();
			const fake = installFakeFileSystemWatch({ ready: 'manual' });
			const watcher = new ProjectWatcher({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager: createMockHmrManager(),
				bridge: createMockBridge(),
			});

			try {
				const subscription = watcher.createWatcherSubscription();
				const rejection = expect(subscription).rejects.toThrow(
					'Filesystem watcher did not become ready within 30000ms',
				);
				await vi.advanceTimersByTimeAsync(30_000);
				await rejection;
				expect(fake.handle.close).toHaveBeenCalledOnce();
			} finally {
				await watcher.close();
				vi.useRealTimers();
			}
		});

		test('closes the watcher when subscription startup fails', async () => {
			const testId = 'watcher-ready-error';
			const config = await createIntegrationConfig(testId);
			const fake = installFakeFileSystemWatch({ ready: 'manual' });
			const watcher = new ProjectWatcher({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager: createMockHmrManager(),
				bridge: createMockBridge(),
			});

			const subscription = watcher.createWatcherSubscription();
			const rejection = expect(subscription).rejects.toThrow('watcher startup failed');
			await fake.emit('error', new Error('watcher startup failed'));
			await rejection;

			expect(fake.handle.close).toHaveBeenCalledOnce();
		});

		test('rejects watcher startup when it is closed before ready', async () => {
			const testId = 'watcher-close-before-ready';
			const config = await createIntegrationConfig(testId);
			const fake = installFakeFileSystemWatch({ ready: 'manual' });
			const watcher = new ProjectWatcher({
				config,
				refreshRouterRoutesCallback: vi.fn(async () => {}),
				hmrManager: createMockHmrManager(),
				bridge: createMockBridge(),
			});

			const subscription = watcher.createWatcherSubscription();
			const rejection = expect(subscription).rejects.toThrow('Filesystem watcher closed before it became ready');
			await watcher.close();
			await rejection;

			expect(fake.handle.close).toHaveBeenCalledOnce();
		});

		test('should not copy non-public files', async () => {
			const config = await createIntegrationConfig('non-public-no-copy');
			const { emit, bridge, hmrManager } = await startWatcherWithFakeFileEvents(config);
			const sourceFile = path.join(config.absolutePaths.srcDir, 'components', 'Button.tsx');
			const wouldBeDestFile = path.join(config.absolutePaths.distDir, 'components', 'Button.tsx');

			writeTestFile(sourceFile, 'export const Button = () => {}');
			await emit('change', sourceFile);

			expect(existsSync(wouldBeDestFile)).toBe(false);
			expect(hmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(sourceFile)], { broadcast: true });
			expect(bridge.reload).not.toHaveBeenCalled();
		});
	});

	describe('Multiple File Operations', () => {
		test('copies public files added one after another and reloads for each', async () => {
			const config = await createIntegrationConfig('multiple-sequential');
			const { emit, bridge } = await startWatcherWithFakeFileEvents(config);

			const files = ['file1.txt', 'file2.txt', 'file3.txt'];
			for (const [index, filename] of files.entries()) {
				const sourceFile = path.join(config.absolutePaths.publicDir, filename);
				const destFile = path.join(config.absolutePaths.distDir, filename);

				writeTestFile(sourceFile, `content-of-${filename}`);
				await emit('add', sourceFile);

				await vi.waitFor(() => expect(readFileSync(destFile, 'utf-8')).toBe(`content-of-${filename}`));
				await vi.waitFor(() => expect(bridge.reload).toHaveBeenCalledTimes(index + 1));
			}
		});

		test('copies public files of mixed types', async () => {
			const config = await createIntegrationConfig('mixed-file-types');
			const { emit } = await startWatcherWithFakeFileEvents(config);

			const files = {
				'robots.txt': 'User-agent: *',
				'manifest.json': '{"name":"app"}',
				'favicon.ico': 'binary-data',
				'sitemap.xml': '<urlset></urlset>',
			};

			for (const [filename, content] of Object.entries(files)) {
				const sourceFile = path.join(config.absolutePaths.publicDir, filename);
				const destFile = path.join(config.absolutePaths.distDir, filename);

				writeTestFile(sourceFile, content);
				await emit('add', sourceFile);

				await vi.waitFor(() => expect(readFileSync(destFile, 'utf-8')).toBe(content));
			}
		});
	});

	describe('Content collection MDX changes', () => {
		test('should notify watch-only processors and still delegate MDX to HMR', async () => {
			const config = await createIntegrationConfig('content-mdx-hmr');
			const onChanges = vi.fn(async () => {});

			config.processors.set('content', {
				getAssetCapabilities: vi.fn(() => []),
				getWatchConfig: vi.fn(() => ({
					paths: [path.join(config.absolutePaths.srcDir, 'content', 'docs')],
					extensions: ['mdx'],
					onChanges,
				})),
			} as never);
			const { emit, bridge, hmrManager } = await startWatcherWithFakeFileEvents(config);

			const mdxPath = path.join(config.absolutePaths.srcDir, 'content', 'docs', 'intro.mdx');
			writeTestFile(mdxPath, '---\ntitle: Intro\n---\n# Intro\n');

			await emit('change', mdxPath);

			await vi.waitFor(() => expect(hmrManager.handleFileChanges).toHaveBeenCalledOnce());
			expect(onChanges).toHaveBeenCalledWith({
				created: [],
				changed: [path.resolve(mdxPath)],
				deleted: [],
				bridge: expect.anything(),
			});
			expect(hmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(mdxPath)], { broadcast: true });
		});
	});
});
