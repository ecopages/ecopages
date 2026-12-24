import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getDevelopmentStylesheetService } from '../dev/stylesheets/development-stylesheet.service.ts';
import { requireAppRuntime, requireBuildRuntime } from '../utils/app-runtime.ts';
import { appLogger } from '../global/app-logger.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { StylesheetInvalidation } from '../plugins/processor.ts';
import { InliningProcessor } from '../__fixtures__/stylesheets/inlining-processor.ts';
import { ScopingProcessor } from '../__fixtures__/stylesheets/scoping-processor.ts';
import { attachDevServerGraph } from '../build/server/dev-server-graph.test-helpers.ts';
import { createTempRoot, startHmrManager, writeSourceFile } from '../adapters/shared/hmr/hmr-manager.test-helpers.ts';
import { createMockBridge, subscribeWithFakeFileSystemWatch } from './project-watcher.test-helpers.ts';

afterEach(() => {
	vi.restoreAllMocks();
});

/**
 * Imports `entry` the way a Page render does, through the app module loader from the dev server graph, and returns
 * its default export.
 */
async function renderServerModule(config: EcoPagesAppConfig, entry: string): Promise<string> {
	const module = await requireAppRuntime(config).moduleLoader.importModule<{ default: string }>(entry);
	return module.default;
}

describe('a stylesheet a component imports as text, when one of its partials changes', () => {
	test('hot-updates the importer with the new CSS and marks the server modules that embed it stale', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const rootDir = fs.realpathSync(createTempRoot('ecopages-watcher-stylesheet-partial'));
		const tokens = writeSourceFile(rootDir, 'src/components/tokens.css', ':root { --accent: red; }\n');
		writeSourceFile(
			rootDir,
			'src/components/card.css',
			"@import './tokens.css';\n.card { color: var(--accent); }\n",
		);
		const script = writeSourceFile(
			rootDir,
			'src/components/card.script.ts',
			"import styles from './card.css';\nexport default styles;\n",
		);
		const config = await finalizeEcoPagesConfig({
			rootDir,
			integrations: [],
			processors: [new InliningProcessor()],
		});
		await attachDevServerGraph(config);
		const { manager, broadcasts } = startHmrManager(config, 1);
		const { emit } = await subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager: manager,
			bridge: createMockBridge(),
			changeDebounceMs: 0,
		});
		const { outputUrl } = await manager.registerScriptEntrypoint(script);
		const request = async (url: string) =>
			(await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`)))?.text();
		const stylesheetImport = async () =>
			/from ['"]([^'"]+card\.css\?v=[^'"]+)['"]/u.exec((await request(outputUrl)) ?? '')?.[1];
		const before = await stylesheetImport();
		expect(await request(before!)).toContain('--accent: red');
		expect(await renderServerModule(config, script)).toContain('--accent: red');

		fs.writeFileSync(tokens, ':root { --accent: blue; }\n');
		await emit('change', tokens);

		await vi.waitFor(() =>
			expect(broadcasts).toContainEqual(expect.objectContaining({ type: 'update', path: outputUrl })),
		);
		expect(broadcasts.some((event) => event.type === 'reload')).toBe(false);
		const after = await stylesheetImport();
		expect(after).not.toBe(before);
		expect(await request(after!)).toContain('--accent: blue');
		expect(await renderServerModule(config, script)).toContain('--accent: blue');
	});
});

/** An {@link InliningProcessor} that invalidates every entry stylesheet for a content change and appends `extra`. */
class ContentScanningProcessor extends InliningProcessor {
	extra = '';

	override invalidateStylesheets(): StylesheetInvalidation {
		return 'all';
	}

	override async transformStylesheet(css: string, file: string) {
		const result = await super.transformStylesheet(css, file);
		return { ...result, css: `${result.css}${this.extra}` };
	}
}

/** An {@link InliningProcessor} that reports what it inlined as Tailwind does, among the files it scanned. */
class InlinedAsContentProcessor extends InliningProcessor {
	private readonly sources = new Map<string, readonly string[]>();

	override async transformStylesheet(css: string, file: string) {
		const { dependencies = [], ...result } = await super.transformStylesheet(css, file);
		this.sources.set(file, dependencies);
		return { ...result, contentSources: dependencies };
	}

	override invalidateStylesheets(files: readonly string[]): StylesheetInvalidation {
		return [...this.sources]
			.filter(([, sources]) => files.some((file) => sources.includes(file)))
			.map(([css]) => css);
	}
}

describe('a stylesheet a component imports as text, when content its Processor scans changes', () => {
	test('hot-updates the importer with the CSS the invalidation hook asked for', async () => {
		const rootDir = fs.realpathSync(createTempRoot('ecopages-watcher-stylesheet-content'));
		writeSourceFile(rootDir, 'src/components/card.css', '.card { color: red; }\n');
		const template = writeSourceFile(rootDir, 'src/components/template.ts', 'export const a = 1;\n');
		const script = writeSourceFile(
			rootDir,
			'src/components/card.script.ts',
			"import styles from './card.css';\nimport { a } from './template.ts';\nexport default [styles, a];\n",
		);
		const processor = new ContentScanningProcessor();
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
		const { manager, broadcasts } = startHmrManager(config, 1);
		const { emit } = await subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager: manager,
			bridge: createMockBridge(),
			changeDebounceMs: 0,
		});
		const { outputUrl } = await manager.registerScriptEntrypoint(script);
		const request = async (url: string) =>
			(await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`)))?.text();
		const stylesheetImport = async () =>
			/from ['"]([^'"]+card\.css\?v=[^'"]+)['"]/u.exec((await request(outputUrl)) ?? '')?.[1];
		const before = await stylesheetImport();
		await request(before!);

		processor.extra = '.scanned { color: blue; }\n';
		fs.writeFileSync(template, 'export const a = 2;\n');
		await emit('change', template);

		await vi.waitFor(() =>
			expect(broadcasts).toContainEqual(expect.objectContaining({ type: 'update', path: outputUrl })),
		);
		const after = await stylesheetImport();
		expect(after).not.toBe(before);
		expect(await request(after!)).toContain('.scanned');
	});
});

describe('a CSS Module a component imports', () => {
	async function setup() {
		vi.stubEnv('NODE_ENV', 'development');
		const rootDir = fs.realpathSync(createTempRoot('ecopages-watcher-css-module'));
		const module = writeSourceFile(rootDir, 'src/components/card.module.css', '.card { color: red; }\n');
		const script = writeSourceFile(
			rootDir,
			'src/components/card.script.ts',
			"import styles from './card.module.css';\nexport default styles;\n",
		);
		const processor = new ScopingProcessor();
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
		processor.setContext(config);
		const { manager, broadcasts } = startHmrManager(config, 1);
		const bridge = createMockBridge();
		const { emit } = await subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager: manager,
			bridge,
			changeDebounceMs: 0,
		});
		const { outputUrl } = await manager.registerScriptEntrypoint(script);
		const request = async (url: string) =>
			(await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`)))?.text();
		const classMapUrl = /from ['"]([^'"]+card\.module\.css\?v=[^'"]+)['"]/u.exec(
			(await request(outputUrl)) ?? '',
		)?.[1];
		expect(await request(classMapUrl!)).toContain('"card":');
		return { module, bridge, broadcasts, emit, outputUrl };
	}

	test('refreshes the delivered stylesheet and leaves the importer alone when only the CSS changes', async () => {
		const { module, bridge, broadcasts, emit, outputUrl } = await setup();

		fs.writeFileSync(module, '.card { color: blue; }\n');
		await emit('change', module);

		await vi.waitFor(() => expect(bridge.cssUpdate).toHaveBeenCalledWith(module));
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(broadcasts.some((event) => event.type === 'update' && event.path === outputUrl)).toBe(false);
		expect(broadcasts.some((event) => event.type === 'reload')).toBe(false);
	});

	test('hot-updates the importer when the class map changes', async () => {
		const { module, bridge, broadcasts, emit, outputUrl } = await setup();

		fs.writeFileSync(module, '.card { color: red; }\n.title { color: blue; }\n');
		await emit('change', module);

		await vi.waitFor(() =>
			expect(broadcasts).toContainEqual(expect.objectContaining({ type: 'update', path: outputUrl })),
		);
		expect(bridge.cssUpdate).toHaveBeenCalledWith(module);
		expect(broadcasts.some((event) => event.type === 'reload')).toBe(false);
	});
});

/** An {@link InliningProcessor} that scopes CSS Modules and throws on an unclosed block. */
class StrictProcessor extends ScopingProcessor {
	override async transformStylesheet(css: string, file: string) {
		if (css.includes('{{')) throw new Error(`Unclosed block in ${path.basename(file)}`);
		return super.transformStylesheet(css, file);
	}
}

describe('the build error of a stylesheet a script imports', () => {
	test.each([
		{ kind: 'a CSS Module', imported: 'card.module.css', edited: 'card.module.css' },
		{ kind: 'a plain stylesheet', imported: 'card.css', edited: 'card.css' },
		{ kind: 'a stylesheet partial', imported: 'card.css', edited: 'tokens.css', partial: true },
	])('leaves the page with the save that fixes $kind', async ({ imported, edited, partial }) => {
		vi.stubEnv('NODE_ENV', 'development');
		vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
		const rootDir = fs.realpathSync(createTempRoot('ecopages-watcher-stylesheet-error'));
		const css = (color: string) => `.card { color: ${color}; }\n`;
		if (partial) writeSourceFile(rootDir, `src/components/${imported}`, `@import './${edited}';\n`);
		const file = writeSourceFile(rootDir, `src/components/${edited}`, css('red'));
		const script = writeSourceFile(
			rootDir,
			'src/components/card.script.ts',
			`import styles from './${imported}';\nexport default styles;\n`,
		);
		const processor = new StrictProcessor();
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
		processor.setContext(config);
		const { manager, broadcasts } = startHmrManager(config, 1);
		const cssUpdate = vi.spyOn(manager.clientBridge, 'cssUpdate');
		const { emit } = await subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager: manager,
			bridge: manager.clientBridge,
			changeDebounceMs: 0,
		});
		const { outputUrl } = await manager.registerScriptEntrypoint(script);
		const request = async (url: string) =>
			(await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`)))?.text();
		const loadPage = async () => {
			const stylesheet = /from ['"]([^'"]+\.css\?v=[^'"]+)['"]/u.exec((await request(outputUrl)) ?? '')?.[1];
			await request(stylesheet!);
		};
		const pendingErrors = () => {
			const pending: string[] = [];
			manager.sendPendingBuildErrors({ send: (payload) => pending.push(payload) });
			return pending;
		};
		await loadPage();

		fs.writeFileSync(file, '.card {{\n');
		await emit('change', file);
		await vi.waitFor(() => expect(pendingErrors()).not.toEqual([]));
		await loadPage();
		manager.reportBuildError(script, 'Unclosed block in the page request');
		broadcasts.length = 0;
		cssUpdate.mockClear();

		fs.writeFileSync(file, css('blue'));
		await emit('change', file);

		await vi.waitFor(() => expect(cssUpdate).toHaveBeenCalled());
		await manager.flushBroadcasts();
		expect(broadcasts.filter((event) => event.type === 'error')).toEqual([]);
		expect(pendingErrors()).toEqual([]);
	});
});

describe('the build error of a CSS Module outside srcDir', () => {
	test('leaves the page when the module is restored to the contents it had, which updates nothing', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
		const rootDir = fs.realpathSync(createTempRoot('ecopages-watcher-outside-stylesheet'));
		const good = '.card { color: red; }\n';
		const file = writeSourceFile(rootDir, 'shared/card.module.css', good);
		const script = writeSourceFile(
			rootDir,
			'src/card.script.ts',
			"import styles from '../shared/card.module.css';\nexport default styles;\n",
		);
		const processor = new StrictProcessor();
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
		processor.setContext(config);
		const { manager, broadcasts } = startHmrManager(config, 1);
		const { emit } = await subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager: manager,
			bridge: manager.clientBridge,
			changeDebounceMs: 0,
		});
		const { outputUrl } = await manager.registerScriptEntrypoint(script);
		const request = async (url: string) =>
			(await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`)))!.text();
		await request(/from ['"]([^'"]+\.css\?v=[^'"]+)['"]/u.exec(await request(outputUrl))![1]!);
		await emit('change', file);
		await vi.waitFor(() => expect(broadcasts).not.toEqual([]));

		fs.writeFileSync(file, '.card {{\n');
		await emit('change', file);
		await vi.waitFor(() => expect(broadcasts.map(({ type }) => type)).toContain('error'));
		broadcasts.length = 0;

		fs.writeFileSync(file, good);
		await emit('change', file);

		await vi.waitFor(() => expect(broadcasts).toEqual([{ type: 'errors-changed' }]));
	});
});

describe('a stylesheet of a linked package the app read, when one of its partials changes', () => {
	test('restarts the dev server', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const root = fs.realpathSync(createTempRoot('ecopages-watcher-linked-stylesheet'));
		const rootDir = `${root}/app`;
		const packageDir = `${root}/ui`;
		fs.mkdirSync(`${rootDir}/node_modules`, { recursive: true });
		fs.writeFileSync(`${rootDir}/package.json`, JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
		fs.mkdirSync(packageDir, { recursive: true });
		fs.writeFileSync(`${packageDir}/package.json`, JSON.stringify({ name: 'ui', module: 'card.css' }));
		fs.symlinkSync(packageDir, `${rootDir}/node_modules/ui`, 'dir');
		const tokens = writeSourceFile(packageDir, 'tokens.css', ':root { --accent: red; }\n');
		writeSourceFile(packageDir, 'card.css', "@import './tokens.css';\n.card { color: var(--accent); }\n");
		const script = writeSourceFile(
			rootDir,
			'src/components/card.script.ts',
			"import styles from '../../../ui/card.css';\nexport default styles;\n",
		);
		const config = await finalizeEcoPagesConfig({
			rootDir,
			integrations: [],
			processors: [new InliningProcessor()],
		});
		await attachDevServerGraph(config);
		const { manager } = startHmrManager(config, 1);
		const onRestartRequest = vi.fn(async (_filePath: string) => {});
		const { emit } = await subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager: manager,
			bridge: createMockBridge(),
			changeDebounceMs: 0,
			onRestartRequest,
		});
		await manager.registerScriptEntrypoint(script);
		expect(await renderServerModule(config, script)).toContain('--accent: red');

		fs.writeFileSync(tokens, ':root { --accent: blue; }\n');
		await emit('change', tokens);

		await vi.waitFor(() => expect(onRestartRequest).toHaveBeenCalledWith(tokens));
	});
});

describe('a stylesheet of a linked package that stylesheets of the app read', () => {
	/** An app with `src/app.css` importing `ui/tokens.css` of a linked package, both processed by `processor`. */
	async function startApp(processor: InliningProcessor) {
		vi.stubEnv('NODE_ENV', 'development');
		const root = fs.realpathSync(createTempRoot('ecopages-watcher-linked-partial'));
		const rootDir = `${root}/app`;
		const packageDir = `${root}/ui`;
		fs.mkdirSync(`${rootDir}/node_modules`, { recursive: true });
		fs.writeFileSync(`${rootDir}/package.json`, JSON.stringify({ dependencies: { ui: 'workspace:*' } }));
		fs.mkdirSync(packageDir, { recursive: true });
		fs.writeFileSync(`${packageDir}/package.json`, JSON.stringify({ name: 'ui' }));
		fs.symlinkSync(packageDir, `${rootDir}/node_modules/ui`, 'dir');
		const tokens = writeSourceFile(packageDir, 'tokens.css', ':root { --accent: red; }\n');
		const appCss = writeSourceFile(rootDir, 'src/app.css', "@import '../../ui/tokens.css';\n");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [processor] });
		const { manager } = startHmrManager(config, 1);
		const cssUpdate = vi.fn<(file: string) => void>();
		const onRestartRequest = vi.fn(async (_filePath: string) => {});
		const { emit, handle } = await subscribeWithFakeFileSystemWatch({
			config,
			refreshRouterRoutesCallback: vi.fn(async () => {}),
			hmrManager: manager,
			bridge: { ...createMockBridge(), cssUpdate },
			changeDebounceMs: 0,
			onRestartRequest,
		});
		await getDevelopmentStylesheetService(config).prewarm();
		const { buildInputIndex } = requireBuildRuntime(config);
		return { appCss, buildInputIndex, cssUpdate, emit, handle, onRestartRequest, packageDir, tokens };
	}

	test('updates the CSS in place when it changes, though a page recorded it', async () => {
		const { appCss, buildInputIndex, cssUpdate, emit, onRestartRequest, tokens } = await startApp(
			new InliningProcessor(),
		);
		buildInputIndex.recordWatchPath(tokens);
		buildInputIndex.register({ consumer: 'html-cache', key: '/' }, [appCss, tokens]);

		fs.writeFileSync(tokens, ':root { --accent: blue; }\n');
		await emit('change', tokens);

		await vi.waitFor(() => expect(cssUpdate).toHaveBeenCalledWith(appCss));
		expect(onRestartRequest).not.toHaveBeenCalled();
	});

	test.each(['entrypoint', 'server-route-module', 'vendor-bundle', 'linked-stylesheet'] as const)(
		'restarts the dev server when a %s reads it too',
		async (consumer) => {
			const { buildInputIndex, emit, onRestartRequest, tokens } = await startApp(new InliningProcessor());
			buildInputIndex.register({ consumer, key: 'reader' }, [tokens]);

			fs.writeFileSync(tokens, ':root { --accent: blue; }\n');
			await emit('change', tokens);

			await vi.waitFor(() => expect(onRestartRequest).toHaveBeenCalledWith(tokens));
		},
	);

	test('watches the package and updates the CSS when the Processor only names it as a content source', async () => {
		const processor = new InlinedAsContentProcessor();
		const { appCss, cssUpdate, emit, handle, onRestartRequest, packageDir, tokens } = await startApp(processor);
		expect(handle.paths).toContain(packageDir);

		fs.writeFileSync(tokens, ':root { --accent: blue; }\n');
		await emit('change', tokens);

		await vi.waitFor(() => expect(cssUpdate).toHaveBeenCalledWith(appCss));
		expect(onRestartRequest).not.toHaveBeenCalled();
	});
});
