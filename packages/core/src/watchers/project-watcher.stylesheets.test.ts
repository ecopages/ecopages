import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getDevelopmentStylesheetService } from '../dev/stylesheets/development-stylesheet.service.ts';
import { AssetFactory } from '../assets/asset-processing-service/asset.factory.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { appLogger } from '../global/app-logger.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { StylesheetInvalidation } from '../plugins/processor.ts';
import type { HmrManager } from '../adapters/shared/hmr/hmr-manager.ts';
import { createApp } from '../adapters/create-app.ts';
import { DevTransformVendorRegistry } from '../dev/transform-server/dev-transform-vendor-registry.ts';
import { StringMarkupRenderer } from '../route-renderer/orchestration/string-markup-renderer.ts';
import { testIntegration } from '../__fixtures__/test-integration.ts';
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

/** An {@link InliningProcessor} that names none of the stylesheets it inlined, as Tailwind's PostCSS plugin does not. */
class SilentProcessor extends InliningProcessor {
	override async transformStylesheet(css: string, file: string) {
		return { css: (await super.transformStylesheet(css, file)).css };
	}
}

/** A {@link SilentProcessor} whose filter leaves out the app's stylesheets, as the `filter` option can. */
class FilteringProcessor extends SilentProcessor {
	override canProcessAsset() {
		return false;
	}
}

class PlainRenderer extends StringMarkupRenderer {
	name = 'plain';
	override async getHtmlTemplate() {
		return ({ children }: { children?: unknown }) =>
			`<html><head></head><body>${String(children ?? '')}</body></html>`;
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

describe('a stylesheet of a linked package that a stylesheet of the app imports', () => {
	interface LinkedAppCase {
		files?: Record<string, string>;
		pages?: readonly string[];
		/** Adds `src/app.css` to every page as an inline `<style>`, as an Integration can. */
		inlineAppStylesheet?: boolean;
		processors?: InliningProcessor[];
		/** The source of `tokens.css` before the edit. */
		tokensSource?: string;
		/** The stylesheet of the package that the edit changes, `tokens.css` by default. */
		edited?: string;
		read?: (config: EcoPagesAppConfig, manager: HmrManager, rootDir: string) => Promise<void>;
	}

	/** The source of a page that imports `stylesheets`. */
	const pageSource = (...stylesheets: string[]) =>
		`import { eco } from '@ecopages/core';
${stylesheets.map((file) => `import '${file}';`).join('\n')}
export default eco.page({ render: () => '<p>page</p>' });
`;

	/**
	 * Starts the watcher of an app whose `src/app.css` imports `tokens.css` of the linked package `@acme/ui`, with
	 * `files` added to the app, renders `pages`, edits a stylesheet of the package and returns what the watcher did.
	 */
	async function editTokens({
		files = {},
		pages = [],
		processors = [new SilentProcessor()],
		tokensSource = ':root { --accent: red; }\n',
		inlineAppStylesheet = false,
		edited = 'tokens.css',
		read,
	}: LinkedAppCase) {
		vi.stubEnv('NODE_ENV', 'development');
		const root = path.fromNative(fs.realpathSync(createTempRoot('ecopages-watcher-linked-partial')));
		const rootDir = path.join(root, 'app');
		const packageDir = path.join(root, 'ui');
		writeSourceFile(
			rootDir,
			'package.json',
			JSON.stringify({ type: 'module', dependencies: { '@acme/ui': 'workspace:*', '@ecopages/core': '*' } }),
		);
		writeSourceFile(
			packageDir,
			'package.json',
			JSON.stringify({
				name: '@acme/ui',
				version: '1.0.0',
				type: 'module',
				exports: { '.': './index.js', './*': './*' },
			}),
		);
		writeSourceFile(packageDir, 'index.js', "export { default as tokens } from './tokens.css';\n");
		writeSourceFile(packageDir, 'styles.css', "@import './tokens.css';\n");
		fs.mkdirSync(path.join(rootDir, 'node_modules/@acme'), { recursive: true });
		fs.symlinkSync(packageDir, path.join(rootDir, 'node_modules/@acme/ui'), 'dir');
		writeSourceFile(packageDir, 'unread.css', '');
		writeSourceFile(packageDir, 'tokens.css', tokensSource);
		const appCss = writeSourceFile(rootDir, 'src/app.css', "@import '../../ui/tokens.css';\n");
		for (const [file, source] of Object.entries(files)) writeSourceFile(rootDir, file, source);

		const config = await finalizeEcoPagesConfig({
			rootDir,
			integrations: [
				testIntegration({
					name: 'plain',
					extensions: ['.plain.ts'],
					renderer: PlainRenderer,
					integrationDependencies: inlineAppStylesheet
						? [
								{
									...AssetFactory.createFileStylesheet({ filepath: appCss, position: 'head' }),
									inline: true,
								},
							]
						: [],
				}),
			],
			processors,
		});
		await attachDevServerGraph(config);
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
		const stylesheets = getDevelopmentStylesheetService(config);
		await stylesheets.prewarm();
		await using app = await createApp({ appConfig: config });
		for (const page of pages) {
			const response = await app.fetch(new Request(`http://localhost:3000${page}`));
			expect(response.status, await response.text()).toBe(200);
		}
		await read?.(config, manager, rootDir);
		const watched = [...handle.paths];

		const changed = path.join(packageDir, edited);
		fs.writeFileSync(changed, ':root { --accent: blue; }\n');
		await emit('change', changed);
		await vi
			.waitFor(() => expect(onRestartRequest).toHaveBeenCalledWith(changed), { timeout: 2_000 })
			.catch(() => undefined);
		return {
			watched,
			packageDir,
			restarted: onRestartRequest.mock.calls.length > 0,
			updated: cssUpdate.mock.calls.map(([file]) => path.relative(rootDir, file)),
		};
	}

	test.each<LinkedAppCase & { reader: string }>([
		{
			reader: 'a page links the stylesheet of the app',
			files: { 'src/pages/index.plain.ts': pageSource('../app.css') },
			pages: ['/'],
		},
		{ reader: 'no page was opened yet' },
		{
			reader: 'the app has no Processor',
			files: { 'src/pages/index.plain.ts': pageSource('../app.css') },
			pages: ['/'],
			processors: [],
		},
		{
			reader: 'the Processor leaves the stylesheet of the app out',
			files: { 'src/pages/index.plain.ts': pageSource('../app.css') },
			pages: ['/'],
			processors: [new FilteringProcessor()],
		},
		{
			reader: 'the stylesheet of the app names it in a @reference',
			files: { 'src/app.css': "@reference '@acme/ui/tokens.css';\n" },
		},
		{
			reader: 'a browser module imports the stylesheet of the app as text',
			files: { 'src/theme.script.ts': "import css from './app.css';\nconsole.log(css);\n" },
			read: async (_config, manager, rootDir) => {
				const { outputUrl } = await manager.registerScriptEntrypoint(path.join(rootDir, 'src/theme.script.ts'));
				const request = async (url: string) =>
					(await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`)))?.text();
				const stylesheet = /from ['"]([^'"]+app\.css\?v=[^'"]+)['"]/u.exec((await request(outputUrl)) ?? '');
				expect(await request(stylesheet![1]!)).toContain('--accent: red');
			},
		},
		{
			reader: 'a page links it',
			files: { 'src/app.css': '', 'src/pages/index.plain.ts': pageSource('@acme/ui/tokens.css') },
			pages: ['/'],
		},
		{
			reader: 'a page links a stylesheet of the package that imports it',
			files: { 'src/app.css': '', 'src/pages/index.plain.ts': pageSource('@acme/ui/styles.css') },
			pages: ['/'],
		},
		{
			reader: 'every page writes the stylesheet of the app into the document',
			files: { 'src/pages/index.plain.ts': pageSource() },
			pages: ['/'],
			inlineAppStylesheet: true,
		},
		{
			reader: 'a <style> of an HTML Page imports it',
			files: {
				'src/app.css': '',
				'src/pages/index.html':
					"<html><head><style>@import '../../../ui/tokens.css';</style></head><body></body></html>",
			},
			pages: ['/'],
		},
		{
			reader: 'a vendor bundle holds it',
			files: { 'src/app.css': '' },
			read: async (config) => {
				const registry = new DevTransformVendorRegistry({ appConfig: config });
				const response = await registry.tryHandleVendorRequest(await registry.resolveVendorUrl('@acme/ui'));
				expect(await response?.text()).toContain('--accent: red');
			},
		},
	])('restarts the dev server when $reader', async (linkedApp) => {
		const { packageDir, ...result } = await editTokens(linkedApp);

		expect(result).toMatchObject({ restarted: true, updated: [] });
		expect(result.watched).toContain(packageDir);
	});

	test('restarts the dev server when the edit fixes the stylesheet that failed since the start', async () => {
		vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);

		const result = await editTokens({ tokensSource: ':root { --accent: red;\n' });

		expect(result).toMatchObject({ restarted: true, updated: [] });
	});

	test('restarts nothing when no stylesheet of the app reads the edited one', async () => {
		const { restarted } = await editTokens({ edited: 'unread.css' });

		expect(restarted).toBe(false);
	});
});
