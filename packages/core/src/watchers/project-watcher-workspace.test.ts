import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, realpathSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, expect, test, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { DevTransformVendorRegistry } from '../dev/transform-server/dev-transform-vendor-registry.ts';
import { ProjectWatcher } from './project-watcher.ts';
import { resolveWorkspacePackageWatchRoots } from './workspace-package-watch-roots.ts';
import { requireBuildRuntime } from '../utils/app-runtime.ts';
import { createMockBridge, createMockHmrManager, installFakeFileSystemWatch } from './project-watcher.test-helpers.ts';
import { startHmrManager } from '../adapters/shared/hmr/hmr-manager.test-helpers.ts';
import type { EcoBuildPlugin } from '../build/contracts/build-types.ts';
import { applyStylesheetProcessors } from '../assets/asset-processing-service/processors/stylesheet/stylesheet-processor-pipeline.ts';
import { Processor } from '../plugins/processor.ts';

/**
 * Longest a test waits for the watcher to report a change.
 *
 * @remarks
 * The platform can deliver a native event seconds late on a busy machine. The deadline is longer than any such
 * delay, so a wait that fails means the event never came. Each test that waits sets a timeout above the sum of its
 * waits.
 */
const EVENT_DEADLINE_MS = 10_000;

function eventually(assertion: () => void): Promise<void> {
	return vi.waitFor(assertion, { timeout: EVENT_DEADLINE_MS, interval: 25 });
}

const roots: string[] = [];
const watchers: ProjectWatcher[] = [];

/**
 * The hook's timeout is above the default because removing a temporary tree takes seconds while other processes
 * write many files, which the native-watcher tests run beside.
 */
afterEach(async () => {
	await Promise.all(watchers.splice(0).map((watcher) => watcher.close()));
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
	vi.restoreAllMocks();
}, 30_000);

test.each(['package', 'dependency', 'add', 'unlink'])(
	'a linked package %s event requests a restart and serves current browser code',
	async (edited) => {
		const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-workspace-watch-'))));
		roots.push(root);
		const rootDir = path.join(root, 'app');
		const packageDir = path.join(root, 'ui');
		const dependencyDir = path.join(root, 'ui-dep');
		mkdirSync(path.join(rootDir, 'node_modules', '@acme'), { recursive: true });
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		mkdirSync(path.join(packageDir, 'node_modules'), { recursive: true });
		mkdirSync(dependencyDir);
		writeFileSync(
			path.join(dependencyDir, 'package.json'),
			JSON.stringify({ name: 'ui-dep', version: '1.0.0', type: 'module', module: 'index.js' }),
		);
		const dependencySource = path.join(dependencyDir, 'index.js');
		writeFileSync(dependencySource, "export const dep = 'dependency-before';");
		symlinkSync(dependencyDir, path.join(packageDir, 'node_modules/ui-dep'), 'dir');
		writeFileSync(
			path.join(rootDir, 'package.json'),
			JSON.stringify({ dependencies: { '@acme/ui': 'workspace:*' } }),
		);
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: '@acme/ui',
				version: '1.0.0',
				type: 'module',
				module: 'src/index.ts',
				dependencies: { 'ui-dep': 'workspace:*' },
			}),
		);
		writeFileSync(
			path.join(packageDir, 'src/index.ts'),
			"export { label } from './button.ts'; export { dep } from 'ui-dep';",
		);
		const button = path.join(packageDir, 'src/button.ts');
		writeFileSync(button, "export const label = 'before-edit';");
		const extra = path.join(packageDir, 'src/extra.ts');
		if (edited === 'unlink') writeFileSync(extra, 'export const extra = 1;');
		symlinkSync(packageDir, path.join(rootDir, 'node_modules/@acme/ui'), 'dir');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const registry = () => new DevTransformVendorRegistry({ appConfig: config });
		const running = registry();
		const oldUrl = await running.resolveVendorUrl('@acme/ui');
		const oldResponse = await running.tryHandleVendorRequest(oldUrl);
		const oldEtag = oldResponse?.headers.get('ETag');
		const oldCode = (await oldResponse?.text()) ?? '';
		expect(oldCode).toContain('before-edit');
		expect(oldCode).toContain('dependency-before');
		const restart = vi.fn(async () => {});
		const hmrManager = createMockHmrManager();
		const watcher = new ProjectWatcher({
			config,
			hmrManager,
			bridge: createMockBridge(),
			refreshRouterRoutesCallback: async () => {},
			onRestartRequest: restart,
			changeDebounceMs: 0,
		});
		watchers.push(watcher);
		const changedPath = edited === 'package' ? button : edited === 'dependency' ? dependencySource : extra;
		const index = requireBuildRuntime(config).buildInputIndex;
		index.recordWatchPath(extra);
		expect(index.hasWatchPath(changedPath)).toBe(true);
		await watcher.createWatcherSubscription();
		expect(resolveWorkspacePackageWatchRoots(config.rootDir)).toContain(packageDir);
		if (edited === 'unlink') rmSync(changedPath);
		else
			writeFileSync(
				changedPath,
				edited === 'package' ? "export const label = 'after-edit';" : "export const dep = 'dependency-after';",
			);
		await eventually(() => expect(restart).toHaveBeenCalledWith(changedPath));
		expect(hmrManager.handleFileChanges).not.toHaveBeenCalled();
		const restarted = registry();
		const newUrl = await restarted.resolveVendorUrl('@acme/ui');
		expect(newUrl).toBe(oldUrl);
		const newResponse = await restarted.tryHandleVendorRequest(newUrl, edited === 'dependency' ? oldEtag : null);
		expect(newResponse?.status).toBe(200);
		expect(await newResponse?.text()).toContain(
			edited === 'package' ? 'after-edit' : edited === 'dependency' ? 'dependency-after' : 'before-edit',
		);
	},
	30_000,
);

test('ignores installed and hidden linked-package files while app source retains HMR', async () => {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-workspace-watch-ignore-'))));
	roots.push(root);
	const rootDir = path.join(root, 'app');
	const linked = path.join(root, 'ui');
	const appSource = path.join(rootDir, 'src', 'pages', 'index.ts');
	const ignoredPaths = [
		path.join(linked, '.cache', 'output.js'),
		path.join(linked, 'src', '.generated.ts'),
		path.join(linked, 'node_modules', 'dep', 'index.js'),
		path.join(rootDir, 'node_modules', 'installed', 'index.js'),
	];
	for (const file of [...ignoredPaths, appSource, path.join(linked, 'src', 'index.ts')]) {
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, 'export const value = 1;');
	}
	writeFileSync(
		path.join(rootDir, 'package.json'),
		JSON.stringify({ dependencies: { ui: 'workspace:*', installed: '1' } }),
	);
	writeFileSync(path.join(linked, 'package.json'), JSON.stringify({ name: 'ui', module: 'src/index.ts' }));
	writeFileSync(path.join(rootDir, 'node_modules', 'installed', 'package.json'), '{}');
	symlinkSync(linked, path.join(rootDir, 'node_modules', 'ui'), 'dir');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	const restart = vi.fn(async (_filePath: string) => {});
	const hmrManager = createMockHmrManager();
	const bridge = createMockBridge();
	const watcher = new ProjectWatcher({
		config,
		hmrManager,
		bridge,
		refreshRouterRoutesCallback: async () => {},
		onRestartRequest: restart,
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(path.join(linked, 'src', 'index.ts'));
	await watcher.createWatcherSubscription();
	const drained = path.join(linked, 'src', 'drained.ts');
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(drained);
	writeFileSync(drained, 'export const value = 1;');
	await eventually(() => expect(restart).toHaveBeenCalledWith(drained));
	restart.mockClear();
	const batchHandler = hmrManager.handleFileChanges;
	if (!batchHandler) throw new Error('Mock HMR manager is missing its batch handler');
	vi.mocked(batchHandler).mockClear();
	vi.mocked(bridge.reload).mockClear();
	for (const file of ignoredPaths) writeFileSync(file, 'export const value = 2;');
	writeFileSync(appSource, 'export const value = 2;');
	await eventually(() => expect(hmrManager.handleFileChanges).toHaveBeenCalledOnce());
	expect(restart.mock.calls.map(([file]) => file).filter((file) => file !== drained)).toEqual([]);
	expect(hmrManager.handleFileChanges).toHaveBeenCalledWith([path.resolve(appSource)], { broadcast: true });
	expect(bridge.reload).not.toHaveBeenCalled();
	for (const file of ignoredPaths)
		expect(hmrManager.handleFileChanges).not.toHaveBeenCalledWith([file], expect.anything());
}, 30_000);

test('restarts for a linked package file the app read or its manifest, and for no other file of it', async () => {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-workspace-watch-unread-'))));
	roots.push(root);
	const rootDir = path.join(root, 'app');
	const packageDir = path.join(root, 'ui');
	const packageSource = path.join(packageDir, 'src/index.ts');
	const manifest = path.join(packageDir, 'package.json');
	mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
	mkdirSync(path.dirname(packageSource), { recursive: true });
	writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
	writeFileSync(packageSource, 'export const value = 1;');
	writeFileSync(manifest, JSON.stringify({ name: 'ui', module: 'src/index.ts' }));
	symlinkSync(packageDir, path.join(rootDir, 'node_modules/ui'), 'dir');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	const fake = installFakeFileSystemWatch();
	const restart = vi.fn(async (_filePath: string) => {});
	const watcher = new ProjectWatcher({
		config,
		hmrManager: createMockHmrManager(),
		bridge: createMockBridge(),
		refreshRouterRoutesCallback: async () => {},
		onRestartRequest: restart,
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(packageSource);
	await watcher.createWatcherSubscription();

	await fake.emit('add', path.join(packageDir, 'src/__screenshots__/button.test.tsx/button-1.png'));
	await fake.emit('change', path.join(packageDir, 'src/button.test.ts'));
	await fake.emit('unlink', path.join(packageDir, 'README.md'));
	expect(restart).not.toHaveBeenCalled();
	await fake.emit('change', manifest);
	await vi.waitFor(() => expect(restart).toHaveBeenCalledWith(manifest));
	restart.mockClear();
	await fake.emit('change', packageSource);
	await vi.waitFor(() => expect(restart).toHaveBeenCalledWith(packageSource));
});

test.each([
	['an edited file server code reads from disk', 'change', 'src/copy.json'],
	['a new file a failing import waits for', 'add', 'src/missing.ts'],
])('reloads the browser for %s in a linked package, though no build read it', async (_case, event, relativePath) => {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-workspace-watch-reload-'))));
	roots.push(root);
	const rootDir = path.join(root, 'app');
	const packageDir = path.join(root, 'ui');
	const packageSource = path.join(packageDir, 'src/index.ts');
	mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
	mkdirSync(path.dirname(packageSource), { recursive: true });
	writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
	writeFileSync(packageSource, "import './missing.ts';");
	writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'ui', module: 'src/index.ts' }));
	symlinkSync(packageDir, path.join(rootDir, 'node_modules/ui'), 'dir');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	const fake = installFakeFileSystemWatch();
	const { manager, broadcasts } = startHmrManager(config, 1);
	const watcher = new ProjectWatcher({
		config,
		hmrManager: manager,
		bridge: createMockBridge(),
		refreshRouterRoutesCallback: async () => {},
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(packageSource);
	await watcher.createWatcherSubscription();
	const changedPath = path.join(packageDir, relativePath);
	writeFileSync(changedPath, '{}');

	await fake.emit(event, changedPath);

	await eventually(() => expect(broadcasts).toContainEqual(expect.objectContaining({ type: 'reload' })));
});

test('restarts for a file of a watched linked package that was saved while the build that first read it ran', async () => {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-workspace-watch-during-'))));
	roots.push(root);
	const rootDir = path.join(root, 'app');
	const packageDir = path.join(root, 'ui');
	const readEarlier = path.join(packageDir, 'src/index.ts');
	const readNow = path.join(packageDir, 'src/second.ts');
	mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
	mkdirSync(path.dirname(readEarlier), { recursive: true });
	writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
	writeFileSync(readEarlier, 'export const value = 1;');
	writeFileSync(readNow, 'export const second = 1;');
	writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'ui', module: 'src/index.ts' }));
	symlinkSync(packageDir, path.join(rootDir, 'node_modules/ui'), 'dir');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	const restart = vi.fn(async (_filePath: string) => {});
	const watcher = new ProjectWatcher({
		config,
		hmrManager: createMockHmrManager(),
		bridge: createMockBridge(),
		refreshRouterRoutesCallback: async () => {},
		onRestartRequest: restart,
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	const index = requireBuildRuntime(config).buildInputIndex;
	index.recordWatchPath(readEarlier);
	await watcher.createWatcherSubscription();
	const applied: string[] = [];
	index.subscribeToChanges((files) => applied.push(...files));

	const buildBegan = Date.now();
	writeFileSync(readNow, 'export const second = 2;');
	await eventually(() => expect(applied).toContain(readNow));
	expect(restart).not.toHaveBeenCalled();
	index.register({ consumer: 'server-route-module', key: 'page' }, [readNow], buildBegan);

	await eventually(() => expect(restart).toHaveBeenCalledWith(readNow));
}, 30_000);

test('does not restart for a file of a watched linked package that was saved before the build that first read it', async () => {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-workspace-watch-before-'))));
	roots.push(root);
	const rootDir = path.join(root, 'app');
	const packageDir = path.join(root, 'ui');
	const readEarlier = path.join(packageDir, 'src/index.ts');
	const readNow = path.join(packageDir, 'src/second.ts');
	mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
	mkdirSync(path.dirname(readEarlier), { recursive: true });
	writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
	writeFileSync(readEarlier, 'export const value = 1;');
	writeFileSync(readNow, 'export const second = 1;');
	writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'ui', module: 'src/index.ts' }));
	symlinkSync(packageDir, path.join(rootDir, 'node_modules/ui'), 'dir');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	installFakeFileSystemWatch();
	const restart = vi.fn(async (_filePath: string) => {});
	const watcher = new ProjectWatcher({
		config,
		hmrManager: createMockHmrManager(),
		bridge: createMockBridge(),
		refreshRouterRoutesCallback: async () => {},
		onRestartRequest: restart,
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	const index = requireBuildRuntime(config).buildInputIndex;
	index.recordWatchPath(readEarlier);
	await watcher.createWatcherSubscription();

	index.register({ consumer: 'server-route-module', key: 'page' }, [readNow], Date.now() + 1_000);
	await new Promise((resolve) => setImmediate(resolve));

	expect(restart).not.toHaveBeenCalled();
});

/**
 * A watched app with a linked package whose root is already watched. `save` changes its file `saved`, which no build
 * has read yet, and waits until the watcher has handled the change; `saveDuringBuild` is a build plugin that does so
 * while a build holds the earlier source.
 *
 * The platform can report one write more than once, so `save` then writes a second file and waits for that change
 * too: a late report of the first save would otherwise reach the watcher after `saved` is recorded. `settle` is that
 * second write alone.
 */
async function createSaveDuringBuild(prefix: string, appFiles: Record<string, string>, savedName = 'saved.ts') {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), prefix))));
	roots.push(root);
	const rootDir = path.join(root, 'app');
	const packageDir = path.join(root, 'ui');
	const readEarlier = path.join(packageDir, 'src/earlier.ts');
	const saved = path.join(packageDir, 'src', savedName);
	mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
	mkdirSync(path.join(rootDir, 'src'), { recursive: true });
	mkdirSync(path.dirname(saved), { recursive: true });
	writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
	for (const [file, source] of Object.entries(appFiles)) writeFileSync(path.join(rootDir, file), source);
	writeFileSync(readEarlier, 'export const earlier = 1;');
	writeFileSync(saved, 'export const value = 1;');
	const after = path.join(packageDir, 'src/after.ts');
	writeFileSync(after, 'export const after = 1;');
	writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'ui', module: 'src/saved.ts' }));
	symlinkSync(packageDir, path.join(rootDir, 'node_modules/ui'), 'dir');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	const restart = vi.fn(async (_filePath: string) => {});
	const watcher = new ProjectWatcher({
		config,
		hmrManager: createMockHmrManager(),
		bridge: createMockBridge(),
		refreshRouterRoutesCallback: async () => {},
		onRestartRequest: restart,
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	const index = requireBuildRuntime(config).buildInputIndex;
	index.recordWatchPath(readEarlier);
	await watcher.createWatcherSubscription();
	const applied: string[] = [];
	index.subscribeToChanges((files) => applied.push(...files));

	let settlements = 0;
	/** Waits until the watcher has handled every change made before the call. */
	const settle = async () => {
		applied.length = 0;
		writeFileSync(after, `export const after = ${++settlements + 1};`);
		await eventually(() => expect(applied).toContain(after));
	};
	const save = async () => {
		writeFileSync(saved, 'export const value = 2;');
		await eventually(() => expect(applied).toContain(saved));
		await settle();
		expect(restart).not.toHaveBeenCalled();
	};

	const saveDuringBuild = (trigger: RegExp): EcoBuildPlugin => {
		let done = false;
		return {
			name: 'save-during-build',
			setup(build) {
				build.transform({ filter: trigger }, async (code) => {
					if (done) return code;
					done = true;
					await save();
					return code;
				});
			},
		};
	};
	return { rootDir, saved, config, index, restart, save, settle, saveDuringBuild };
}

test('restarts for a file of a linked package that was saved while the vendor build that first read it ran', async () => {
	const { saved, config, restart, saveDuringBuild } = await createSaveDuringBuild('eco-save-during-vendor-', {});
	const registry = new DevTransformVendorRegistry({
		appConfig: config,
		resolveVendorBundlePlugins: async () => [saveDuringBuild(/saved\.ts$/)],
	});

	await registry.tryHandleVendorRequest(await registry.resolveVendorUrl('ui'));

	await eventually(() => expect(restart).toHaveBeenCalledWith(saved));
}, 30_000);

test('restarts for a linked stylesheet that was saved while the Processor that first reported it ran', async () => {
	const { rootDir, saved, config, restart, save } = await createSaveDuringBuild(
		'eco-save-during-stylesheet-',
		{},
		'theme.css',
	);
	let done = false;
	class ReportingProcessor extends Processor {
		async setup(): Promise<void> {}

		/** Saves once: the watcher processes the saved stylesheet with this Processor too. */
		override async transformStylesheet(css: string) {
			if (done) return { css };
			done = true;
			await save();
			return { css, dependencies: [saved] };
		}
	}
	config.processors.set(
		'reporting',
		new ReportingProcessor({ name: 'reporting', capabilities: [{ kind: 'stylesheet', extensions: ['*.css'] }] }),
	);

	await applyStylesheetProcessors(config, '.a {}', path.join(rootDir, 'src/entry.css'));

	await eventually(() => expect(restart).toHaveBeenCalledWith(saved));
}, 30_000);

test.each([undefined, Number.MAX_SAFE_INTEGER])(
	'restarts for a saved linked file first recorded with the time %s, once a build that began before the save records it',
	async (firstReadSince) => {
		const { saved, index, restart, save } = await createSaveDuringBuild('eco-save-earlier-time-', {});
		const buildBegan = Date.now();
		await save();
		index.recordWatchPath(saved, firstReadSince);

		index.register({ consumer: 'entrypoint', key: saved }, [saved], buildBegan);

		await eventually(() => expect(restart).toHaveBeenCalledWith(saved));
	},
	30_000,
);

test.each([
	{
		read: 'imports',
		source: "export { value } from '../../ui/src/saved';",
		trigger: /entry\.script\.ts$/,
	},
	{ read: 'inlines through a plugin', source: 'export const value = 1;', trigger: /entry\.script\.ts$/ },
])(
	'restarts for a linked package file that was saved while the first compile of a browser module that $read it ran',
	async ({ read, source, trigger }) => {
		const { rootDir, saved, config, restart, saveDuringBuild } = await createSaveDuringBuild(
			'eco-save-during-compile-',
			{ 'src/entry.script.ts': source },
		);
		const { manager } = startHmrManager(config);
		const inlines: EcoBuildPlugin = {
			name: 'inlines-linked-file',
			setup(build) {
				build.transform({ filter: trigger }, (code) => {
					build.addWatchFile(saved);
					return code;
				});
			},
		};
		manager.registerDevTransformContributor({
			ownsModule: () => true,
			getModulePlugins: async () => [...(read === 'imports' ? [] : [inlines]), saveDuringBuild(trigger)],
		});
		const { outputUrl } = await manager.registerScriptEntrypoint(path.join(rootDir, 'src/entry.script.ts'));

		const response = await manager.tryHandleDevClientRequest(new Request(new URL(outputUrl, 'http://localhost')));

		expect(response?.status).toBe(200);
		await eventually(() => expect(restart).toHaveBeenCalledWith(saved));
	},
	30_000,
);

test('restarts at the save of a file a crawled module imports, and not again when the module is first requested', async () => {
	const { rootDir, saved, config, restart, settle } = await createSaveDuringBuild('eco-save-after-crawl-', {
		'src/entry.script.ts': "export { value } from '../../ui/src/saved';",
	});
	const { manager } = startHmrManager(config);
	const entry = path.join(rootDir, 'src/entry.script.ts');
	await manager.warmupBrowserGraph([entry]);

	writeFileSync(saved, 'export const value = 2;');
	await eventually(() => expect(restart).toHaveBeenCalledWith(saved));
	await settle();
	restart.mockClear();
	const { outputUrl } = await manager.registerScriptEntrypoint(entry);
	const response = await manager.tryHandleDevClientRequest(new Request(new URL(outputUrl, 'http://localhost')));
	expect(response?.status).toBe(200);
	await settle();

	expect(restart).not.toHaveBeenCalled();
}, 40_000);

test('activates a linked package root when a build input is recorded after startup', async () => {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-workspace-watch-late-'))));
	roots.push(root);
	const rootDir = path.join(root, 'app');
	const packageDir = path.join(root, 'ui');
	const packageSource = path.join(packageDir, 'src/index.ts');
	const packageDoc = path.join(packageDir, 'README.md');
	mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
	mkdirSync(path.dirname(packageSource), { recursive: true });
	writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
	writeFileSync(packageSource, 'export const value = 1;');
	writeFileSync(packageDoc, '# UI');
	writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'ui', module: 'src/index.ts' }));
	symlinkSync(packageDir, path.join(rootDir, 'node_modules/ui'), 'dir');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	config.additionalWatchPaths = ['../**/*.md'];
	const fake = installFakeFileSystemWatch();
	const restart = vi.fn(async (_filePath: string) => {});
	const watcher = new ProjectWatcher({
		config,
		hmrManager: createMockHmrManager(),
		bridge: createMockBridge(),
		refreshRouterRoutesCallback: async () => {},
		onRestartRequest: restart,
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	await watcher.createWatcherSubscription();

	expect(fake.watch.mock.calls[0]?.[0]).not.toContain(packageDir);
	const ignored = fake.watch.mock.calls[0]?.[1].ignored;
	expect(
		ignored?.(packageSource, { isFile: true, isDirectory: false, isSymbolicLink: false, size: 1, mtimeMs: 0 }),
	).toBe(true);
	expect(
		ignored?.(packageDoc, { isFile: true, isDirectory: false, isSymbolicLink: false, size: 1, mtimeMs: 0 }),
	).toBe(false);
	fake.handle.add.mockRejectedValueOnce(new Error('temporary watch failure'));
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(packageSource, 1000);
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(path.join(packageDir, 'src/second.ts'));
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(path.join(packageDir, 'src/third.ts'));
	expect(fake.handle.add).toHaveBeenCalledTimes(1);
	await vi.waitFor(() => expect(fake.handle.add).toHaveBeenCalledTimes(2));
	expect(fake.handle.add.mock.calls).toEqual([
		[[packageDir], 1000],
		[[packageDir], 1000],
	]);
	expect(fake.handle.paths).toContain(packageDir);
	expect(
		ignored?.(packageSource, { isFile: true, isDirectory: false, isSymbolicLink: false, size: 1, mtimeMs: 0 }),
	).toBe(false);
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(path.join(packageDir, 'src/fourth.ts'));
	expect(fake.handle.add).toHaveBeenCalledTimes(2);
	await fake.emit('change', packageSource);
	expect(restart).toHaveBeenCalledWith(packageSource);
});

test('watches a build input recorded after startup under an additional watch path base', async () => {
	const rootDir = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-watch-glob-base-input-'))));
	roots.push(rootDir);
	const dataFile = path.join(rootDir, 'data', 'site.json');
	mkdirSync(path.dirname(dataFile), { recursive: true });
	writeFileSync(dataFile, '{}');
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	config.additionalWatchPaths = ['**/*.md'];
	const fake = installFakeFileSystemWatch();
	const watcher = new ProjectWatcher({
		config,
		hmrManager: createMockHmrManager(),
		bridge: createMockBridge(),
		refreshRouterRoutesCallback: async () => {},
		onRestartRequest: async () => {},
		changeDebounceMs: 0,
	});
	watchers.push(watcher);
	await watcher.createWatcherSubscription();

	const ignored = fake.watch.mock.calls[0]?.[1].ignored;
	const fileStats = { isFile: true, isDirectory: false, isSymbolicLink: false, size: 2, mtimeMs: 0 };
	expect(ignored?.(dataFile, fileStats)).toBe(true);
	requireBuildRuntime(config).buildInputIndex.recordWatchPath(dataFile, 1000);
	expect(fake.handle.add).toHaveBeenCalledWith([dataFile], 1000);
	expect(ignored?.(dataFile, fileStats)).toBe(false);
});
