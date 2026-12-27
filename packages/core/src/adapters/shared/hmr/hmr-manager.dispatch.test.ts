import assert from 'node:assert/strict';
import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, test, vi } from 'vitest';
import { appLogger } from '../../../global/app-logger.ts';
import { DEV_TRANSFORM_URL_PREFIX } from '../../../dev/transform-server/dev-transform-url.ts';
import { HmrStrategy, HmrStrategyType, type HmrAction } from '../../../hmr/hmr-strategy.ts';
import type { ClientBridgeEvent } from '../../../types/contracts.ts';
import { HmrManager } from './hmr-manager.ts';
import { createTempRoot, startHmrManagerAt } from './hmr-manager.test-helpers.ts';

class FakeHmrStrategy extends HmrStrategy {
	readonly type: HmrStrategyType;
	private readonly _matches: (filePath: string) => boolean;
	private readonly _action: HmrAction | ((filePath: string) => HmrAction);
	readonly processedFiles: string[] = [];

	constructor(
		type: HmrStrategyType,
		matchFn: (filePath: string) => boolean,
		action: HmrAction | ((filePath: string) => HmrAction),
	) {
		super();
		this.type = type;
		this._matches = matchFn;
		this._action = action;
	}

	matches(filePath: string): boolean {
		return this._matches(filePath);
	}

	async process(filePath: string): Promise<HmrAction> {
		this.processedFiles.push(filePath);
		return typeof this._action === 'function' ? this._action(filePath) : this._action;
	}
}

afterEach(() => {
	vi.restoreAllMocks();
});

function collectPendingBuildErrors(manager: HmrManager): ClientBridgeEvent[] {
	const received: ClientBridgeEvent[] = [];
	manager.sendPendingBuildErrors({ send: (payload) => received.push(JSON.parse(payload)) });
	return received;
}

describe('handleFileChanges dispatch', () => {
	test('dispatches every file in a batch and coalesces the browser update', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-batch');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const firstFile = path.join(srcDir, 'first.tsx');
		const secondFile = path.join(srcDir, 'second.tsx');
		fs.writeFileSync(firstFile, 'export const first = true;\n', 'utf8');
		fs.writeFileSync(secondFile, 'export const second = true;\n', 'utf8');
		const strategy = new FakeHmrStrategy(
			HmrStrategyType.INTEGRATION,
			(filePath) => filePath === firstFile || filePath === secondFile,
			(filePath) => ({
				type: 'broadcast',
				events: [{ type: 'update', path: `/@eco/dev/${path.basename(filePath)}`, timestamp: 1 }],
			}),
		);
		manager.registerStrategy(strategy);

		await manager.handleFileChanges([firstFile, secondFile]);

		assert.deepEqual(strategy.processedFiles, [firstFile, secondFile]);
		assert.deepEqual(broadcasts, [
			{ type: 'update', path: '/@eco/dev/first.tsx', timestamp: 1 },
			{ type: 'update', path: '/@eco/dev/second.tsx', timestamp: 1 },
		]);
	});

	test('stamps every event of a batch with one batch number, and a later batch with a higher one', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-batch-number');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, batches } = await startHmrManagerAt(rootDir, 1);
		const files = ['first.tsx', 'second.tsx'].map((name) => path.join(srcDir, name));
		for (const file of files) fs.writeFileSync(file, 'export const value = true;\n', 'utf8');
		manager.registerStrategy(
			new FakeHmrStrategy(
				HmrStrategyType.INTEGRATION,
				(filePath) => files.includes(filePath),
				(filePath) => ({
					type: 'broadcast',
					events: [{ type: 'update', path: `/@eco/dev/${path.basename(filePath)}`, timestamp: 1 }],
				}),
			),
		);

		await manager.handleFileChanges(files);
		await manager.handleFileChanges([files[0]!]);

		const [first, second, third] = batches;
		assert.equal(typeof first, 'number');
		assert.equal(second, first);
		assert.ok(third! > first!);
	});

	test('sends the change of an update that only broke its module with the error that follows', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-broken-change');
		const file = path.join(rootDir, 'src/widget.script.ts');
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, 'export const widget = 1;\n', 'utf8');
		const { manager, broadcasts, changes } = await startHmrManagerAt(rootDir, 1);
		const url = await manager.registerEntrypoint(file);
		await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`));
		broadcasts.length = 0;
		changes.length = 0;

		fs.writeFileSync(file, 'export const widget = ;\n', 'utf8');
		await manager.handleFileChanges([file]);

		assert.deepEqual(
			broadcasts.map(({ type }) => type),
			['error'],
		);
		assert.deepEqual(changes, [manager.getLatestChange()]);
		assert.ok(manager.getLatestChange() > 0);
	});

	test('counts the change of a batch that no connected browser hears of', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-unheard-change');
		const file = path.join(rootDir, 'src/first.tsx');
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, 'export const first = true;\n', 'utf8');
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 0);
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === file, {
				type: 'broadcast',
				events: [{ type: 'layout-update' }],
			}),
		);
		const rendered = manager.getLatestChange();

		await manager.handleFileChanges([file]);

		assert.deepEqual(broadcasts, []);
		assert.ok(manager.getLatestChange() > rendered);
	});

	test('a reload from one file in a batch replaces the updates from the others', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-reload-wins');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const firstFile = path.join(srcDir, 'first.tsx');
		const secondFile = path.join(srcDir, 'second.tsx');
		fs.writeFileSync(firstFile, 'export const first = true;\n', 'utf8');
		fs.writeFileSync(secondFile, 'export const second = true;\n', 'utf8');
		manager.registerStrategy(
			new FakeHmrStrategy(
				HmrStrategyType.INTEGRATION,
				(filePath) => filePath === firstFile || filePath === secondFile,
				(filePath) => ({
					type: 'broadcast',
					events: [
						filePath === firstFile
							? { type: 'update', path: '/@eco/dev/first.tsx', timestamp: 1 }
							: { type: 'reload' },
					],
				}),
			),
		);

		await manager.handleFileChanges([firstFile, secondFile]);

		assert.deepEqual(broadcasts, [{ type: 'reload' }]);
	});

	test('one layout-update for a batch still says that the document changed', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-document-changed');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);
		const files = ['template.tsx', 'layout.tsx'].map((name) => path.join(srcDir, name));
		for (const file of files) fs.writeFileSync(file, 'export const value = true;\n', 'utf8');
		manager.registerStrategy(
			new FakeHmrStrategy(
				HmrStrategyType.INTEGRATION,
				(filePath) => files.includes(filePath),
				(filePath) => ({
					type: 'broadcast',
					events: [
						{
							type: 'layout-update',
							path: filePath,
							timestamp: 1,
							...(filePath === files[0] ? { documentChanged: true } : {}),
						},
					],
				}),
			),
		);

		await manager.handleFileChanges(files);

		assert.deepEqual(
			broadcasts.map(({ type, documentChanged }) => ({ type, documentChanged })),
			[{ type: 'layout-update', documentChanged: true }],
		);
	});

	test('a file that fails to process does not drop the rest of the batch, and its error is sent last', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-failing-file');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const firstFile = path.join(srcDir, 'first.tsx');
		const secondFile = path.join(srcDir, 'second.tsx');
		fs.writeFileSync(firstFile, 'export const first = true;\n', 'utf8');
		fs.writeFileSync(secondFile, 'export const second = true;\n', 'utf8');
		manager.registerStrategy(
			new FakeHmrStrategy(
				HmrStrategyType.INTEGRATION,
				(filePath) => filePath === firstFile || filePath === secondFile,
				(filePath) => {
					if (filePath === firstFile) {
						throw new Error('first failed');
					}
					return {
						type: 'broadcast',
						events: [{ type: 'update', path: '/@eco/dev/second.tsx', timestamp: 1 }],
					};
				},
			),
		);

		await manager.handleFileChanges([firstFile, secondFile]);

		assert.deepEqual(broadcasts, [
			{ type: 'update', path: '/@eco/dev/second.tsx', timestamp: 1 },
			{ type: 'error', message: 'first failed' },
		]);
	});

	test('keeps the newest timestamp when a repeated client update is coalesced', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-newest-timestamp');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const firstFile = path.join(srcDir, 'first.tsx');
		const secondFile = path.join(srcDir, 'second.tsx');
		fs.writeFileSync(firstFile, 'export const first = true;\\n', 'utf8');
		fs.writeFileSync(secondFile, 'export const second = true;\\n', 'utf8');
		const strategy = new FakeHmrStrategy(
			HmrStrategyType.INTEGRATION,
			(filePath) => filePath === firstFile || filePath === secondFile,
			(filePath) => ({
				type: 'broadcast',
				events: [{ type: 'update', path: '/@eco/dev/shared.js', timestamp: filePath === firstFile ? 5 : 10 }],
			}),
		);
		manager.registerStrategy(strategy);

		await manager.handleFileChanges([firstFile, secondFile]);

		assert.deepEqual(broadcasts, [{ type: 'update', path: '/@eco/dev/shared.js', timestamp: 10 }]);
	});

	test('CSS file change routes to DefaultHmrStrategy and broadcasts reload', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-css');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const cssFile = path.join(rootDir, 'src', 'styles', 'main.css');
		fs.mkdirSync(path.dirname(cssFile), { recursive: true });
		fs.writeFileSync(cssFile, 'body {}\n', 'utf8');
		await manager.handleFileChanges([cssFile]);

		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0].type, 'reload');
		assert.equal(broadcasts[0].path, cssFile);
	});

	test('HTML Page change routes to TemplateSourceHmrStrategy and broadcasts layout-update', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-html');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const htmlFile = path.join(rootDir, 'src', 'pages', 'index.html');
		fs.mkdirSync(path.dirname(htmlFile), { recursive: true });
		fs.writeFileSync(htmlFile, '<div>Hello</div>\n', 'utf8');
		await manager.handleFileChanges([htmlFile]);

		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0].type, 'layout-update');
		assert.equal(broadcasts[0].path, htmlFile);
	});

	test('refreshes every open page with one layout-update when a Processor input was created, with no file to process', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-refresh-pages');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		await manager.handleFileChanges([], { refreshPages: true });

		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0].type, 'layout-update');
		assert.equal(broadcasts[0].path, undefined);
	});

	test('HTML file outside the source directory falls through to DefaultHmrStrategy reload', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-html-outside-src');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const htmlFile = path.join(rootDir, 'fragments', 'banner.html');
		fs.mkdirSync(path.dirname(htmlFile), { recursive: true });
		fs.writeFileSync(htmlFile, '<div>Banner</div>\n', 'utf8');
		await manager.handleFileChanges([htmlFile]);

		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0].type, 'reload');
	});

	test('TS file with no registered entrypoints falls through to DefaultHmrStrategy reload', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-ts-fallback');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const tsFile = path.join(srcDir, 'component.ts');
		fs.writeFileSync(tsFile, 'export const component = true;\n', 'utf8');
		await manager.handleFileChanges([tsFile]);

		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0].type, 'reload');
		assert.equal(broadcasts[0].path, tsFile);
	});

	test('reloads for a classic script no entrypoint imports while a module entrypoint is watched', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-classic-script');
		const pagesDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(path.join(pagesDir, 'classic'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const moduleScript = path.join(pagesDir, 'counter.ts');
		fs.writeFileSync(moduleScript, 'export const counter = true;\n', 'utf8');
		await manager.registerScriptEntrypoint(moduleScript);
		assert.equal(manager.getWatchedFiles().size, 1);

		const classicScript = path.join(pagesDir, 'classic', 'greeting.ts');
		fs.writeFileSync(classicScript, 'function greet(name: string) {\n\treturn name;\n}\n', 'utf8');
		await manager.handleFileChanges([classicScript]);

		assert.deepEqual(broadcasts, [{ type: 'reload', path: classicScript, message: 'fallback-strategy' }]);
	});

	test('updates the entrypoint that imports a changed module once the dev transform has served it', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-served-dependency');
		const pagesDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(path.join(pagesDir, 'lib'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const moduleScript = path.join(pagesDir, 'counter.ts');
		const direct = path.join(pagesDir, 'lib', 'direct.ts');
		const deep = path.join(pagesDir, 'lib', 'deep.ts');
		fs.writeFileSync(moduleScript, "import { direct } from './lib/direct.ts';\nconsole.log(direct);\n", 'utf8');
		fs.writeFileSync(direct, "import { deep } from './deep.ts';\nexport const direct = deep;\n", 'utf8');
		fs.writeFileSync(deep, 'export const deep = 1;\n', 'utf8');
		const { outputUrl } = await manager.registerScriptEntrypoint(moduleScript);
		const response = await manager.tryHandleDevClientRequest(new Request(`http://localhost${outputUrl}`));
		assert.equal(response?.status, 200);

		fs.writeFileSync(direct, "import { deep } from './deep.ts';\nexport const direct = deep + 1;\n", 'utf8');
		await manager.handleFileChanges([direct]);
		assert.deepEqual(broadcasts, [
			{
				type: 'update',
				path: outputUrl,
				timestamp: broadcasts[0]?.timestamp,
				moduleUrl: `${outputUrl}?v=${broadcasts[0]?.moduleUrl?.split('?v=')[1]}`,
			},
		]);
		assert.match(broadcasts[0]?.moduleUrl ?? '', /\?v=\d+$/u);

		broadcasts.length = 0;
		fs.writeFileSync(deep, 'export const deep = 2;\n', 'utf8');
		await manager.handleFileChanges([deep]);
		assert.deepEqual(broadcasts, [{ type: 'reload', path: deep, message: 'fallback-strategy' }]);
	});

	test('broadcast:false suppresses events even when the strategy returns a broadcast action', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-no-broadcast');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const cssFile = path.join(rootDir, 'src', 'main.css');
		fs.writeFileSync(cssFile, 'body {}\n', 'utf8');
		await manager.handleFileChanges([cssFile], { broadcast: false });

		assert.equal(broadcasts.length, 0);
	});

	test.each<{ scenario: string; action: HmrAction }>([
		{
			scenario: 'strategy events',
			action: {
				type: 'broadcast',
				events: [{ type: 'update', path: `${DEV_TRANSFORM_URL_PREFIX}/dropped.js`, timestamp: 1 }],
			},
		},
		{ scenario: 'the fallback reload', action: { type: 'none' } },
	])('drops $scenario and says so when no browser is connected', async ({ action }) => {
		const rootDir = createTempRoot('ecopages-dispatch-no-subscribers');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 0);
		const debugSpy = vi.spyOn(appLogger, 'debug').mockReturnValue(appLogger);

		const changedFile = path.join(rootDir, 'src', 'dropped.ts');
		fs.writeFileSync(changedFile, 'export const dropped = true;\n', 'utf8');
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === changedFile, action),
		);

		await manager.handleFileChanges([changedFile]);

		assert.deepEqual(broadcasts, []);
		assert.deepEqual(collectPendingBuildErrors(manager), []);
		assert.ok(
			debugSpy.mock.calls.some(([message]) =>
				String(message).endsWith(`No browser connected; dropping HMR events for ${changedFile}`),
			),
		);
	});

	test('reloads a connected browser when a strategy returns no events for an unregistered file', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-fallback-reload');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const changedFile = path.join(rootDir, 'src', 'fallback.ts');
		fs.writeFileSync(changedFile, 'export const fallback = true;\n', 'utf8');
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === changedFile, { type: 'none' }),
		);

		await manager.handleFileChanges([changedFile]);

		assert.deepEqual(broadcasts, [{ type: 'reload' }]);
	});

	test('an update a Processor sends through the client bridge names the URL the importers import the module at', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-bridge-update');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);
		const scriptPath = path.join(srcDir, 'widget.script.ts');
		fs.writeFileSync(scriptPath, 'export const widget = true;\n', 'utf8');
		const { outputUrl } = await manager.registerScriptEntrypoint(scriptPath);

		manager.clientBridge.update(outputUrl);
		await manager.flushBroadcasts();

		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0]?.type, 'update');
		assert.match(broadcasts[0]?.moduleUrl ?? '', /\/widget\.script\.ts\?v=\d+$/u);
	});

	test('a reload and an error a Processor sends after an update leave after it, in the order sent', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-bridge-order');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);
		const scriptPath = path.join(srcDir, 'widget.script.ts');
		fs.writeFileSync(scriptPath, 'export const widget = true;\n', 'utf8');
		const { outputUrl } = await manager.registerScriptEntrypoint(scriptPath);

		manager.clientBridge.update(outputUrl);
		manager.clientBridge.reload();
		manager.clientBridge.error('processor failed');
		await manager.flushBroadcasts();

		assert.deepEqual(
			broadcasts.map((event) => event.type),
			['update', 'reload', 'error'],
		);
	});

	test('a css-update is followed by the errors that still stand, and by none a changed file ended', async () => {
		const rootDir = createTempRoot('ecopages-bridge-css-errors');
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);
		const file = path.join(rootDir, 'src', 'card.module.css');
		const errors = () => broadcasts.filter((event) => event.type === 'error').map((event) => event.message);
		manager.reportBuildError(path.join(rootDir, 'src', 'page.tsx'), 'Unclosed block');
		broadcasts.length = 0;

		manager.clientBridge.cssUpdate(file);
		assert.deepEqual(errors(), ['Unclosed block']);

		broadcasts.length = 0;
		manager.markFilesChanged([file]);
		manager.clientBridge.cssUpdate(file);
		assert.deepEqual(errors(), []);
	});

	test('registered script entrypoints still route through integration strategies', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-script-strategy');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const scriptPath = path.join(srcDir, 'widget.script.ts');
		fs.writeFileSync(scriptPath, 'export const widget = true;\n', 'utf8');

		const registered = await manager.registerScriptEntrypoint(scriptPath);
		const outputUrl = registered.outputUrl;

		const integrationEvent: ClientBridgeEvent = {
			type: 'update',
			path: outputUrl,
			timestamp: 1,
		};
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === scriptPath, {
				type: 'broadcast',
				events: [integrationEvent],
			}),
		);

		await manager.handleFileChanges([scriptPath]);

		assert.equal(broadcasts.length, 1);
		assert.deepEqual(broadcasts[0], {
			...integrationEvent,
			moduleUrl: `${outputUrl}?v=${broadcasts[0]?.moduleUrl?.split('?v=')[1]}`,
		});
		assert.match(broadcasts[0]?.moduleUrl ?? '', /\?v=\d+$/u);
		assert.equal(outputUrl, `${DEV_TRANSFORM_URL_PREFIX}/widget.script.ts`);
	});

	test('names the URL its importers import on an update inside a fallback, and on none outside the dev transform', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-fallback-module-url');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);
		const scriptPath = path.join(srcDir, 'widget.script.ts');
		fs.writeFileSync(scriptPath, 'export const widget = true;\n', 'utf8');
		const { outputUrl } = await manager.registerScriptEntrypoint(scriptPath);
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === scriptPath, {
				type: 'broadcast',
				events: [
					{
						type: 'update',
						path: '/assets/built/other.js',
						timestamp: 1,
						fallback: [{ type: 'update', path: outputUrl, timestamp: 1 }],
					},
				],
			}),
		);

		await manager.handleFileChanges([scriptPath]);

		const [event] = broadcasts;
		assert.equal(event?.moduleUrl, undefined);
		assert.match(event?.fallback?.[0]?.moduleUrl ?? '', /\/widget\.script\.ts\?v=\d+$/u);
	});

	test('INTEGRATION strategy wins over DefaultHmrStrategy for matched files', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-integration-priority');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const customFile = path.join(rootDir, 'src', 'component.jsx');
		fs.writeFileSync(customFile, 'export default null;\n', 'utf8');
		const integrationEvent: ClientBridgeEvent = {
			type: 'update',
			path: `${DEV_TRANSFORM_URL_PREFIX}/component.jsx`,
			timestamp: 1,
		};
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === customFile, {
				type: 'broadcast',
				events: [integrationEvent],
			}),
		);

		await manager.handleFileChanges([customFile]);

		assert.equal(broadcasts.length, 1);
		assert.deepEqual(broadcasts[0], {
			...integrationEvent,
			moduleUrl: `${DEV_TRANSFORM_URL_PREFIX}/component.jsx?v=${broadcasts[0]?.moduleUrl?.split('?v=')[1]}`,
		});
		assert.match(broadcasts[0]?.moduleUrl ?? '', /\?v=\d+$/u);
	});

	test('action.type none suppresses broadcast for registered entrypoints', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-none-action');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const scriptPath = path.join(srcDir, 'silent.script.ts');
		fs.writeFileSync(scriptPath, 'export const silent = true;\n', 'utf8');
		await manager.registerScriptEntrypoint(scriptPath);
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === scriptPath, { type: 'none' }),
		);

		await manager.handleFileChanges([scriptPath]);

		assert.equal(broadcasts.length, 0);
	});

	test('all events returned by a strategy are each broadcast individually', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-multi-event');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const customFile = path.join(rootDir, 'src', 'multi.ts');
		fs.writeFileSync(customFile, 'export const multi = true;\n', 'utf8');
		const events: ClientBridgeEvent[] = [
			{ type: 'update', path: `${DEV_TRANSFORM_URL_PREFIX}/a.js`, timestamp: 1 },
			{ type: 'update', path: `${DEV_TRANSFORM_URL_PREFIX}/b.js`, timestamp: 2 },
		];
		manager.registerStrategy(
			new FakeHmrStrategy(HmrStrategyType.INTEGRATION, (filePath) => filePath === customFile, {
				type: 'broadcast',
				events,
			}),
		);

		await manager.handleFileChanges([customFile]);

		assert.equal(broadcasts.length, 2);
		assert.deepEqual(broadcasts, events);
	});

	test('broadcasts a dev-transform build error to the browser without terminal colour codes', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-build-error');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);

		const scriptPath = path.join(srcDir, 'broken.script.ts');
		fs.writeFileSync(scriptPath, 'export const broken = ;\n', 'utf8');
		const { outputUrl } = await manager.registerScriptEntrypoint(scriptPath);

		const response = await manager.tryHandleDevClientRequest(new Request(`http://localhost${outputUrl}`));

		assert.equal(response?.status, 500);
		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0].type, 'error');
		assert.match(broadcasts[0].message ?? '', /PARSE_ERROR/);
		assert.match(broadcasts[0].message ?? '', /broken\.script\.ts/);
		assert.equal(broadcasts[0].message?.includes('\u001b['), false);
	});

	test('sends a build error to a browser that connects after it was broadcast', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-late-build-error');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager } = await startHmrManagerAt(rootDir, 0);

		const scriptPath = path.join(srcDir, 'late.script.ts');
		fs.writeFileSync(scriptPath, 'export const late = ;\n', 'utf8');
		const { outputUrl } = await manager.registerScriptEntrypoint(scriptPath);
		await manager.tryHandleDevClientRequest(new Request(`http://localhost${outputUrl}`));

		const received = collectPendingBuildErrors(manager);

		assert.equal(received.length, 1);
		assert.equal(received[0].type, 'error');
		assert.match(received[0].message ?? '', /late\.script\.ts/);
	});

	test.each([
		{
			scenario: 'the failing script is fixed',
			change: (scriptPath: string) => {
				fs.writeFileSync(scriptPath, 'export const cleared = 1;\n', 'utf8');
				return scriptPath;
			},
		},
		{
			scenario: 'the failing script is removed',
			change: (scriptPath: string) => {
				fs.rmSync(scriptPath);
				return scriptPath;
			},
		},
	])('stops sending a recorded build error once $scenario', async ({ change }) => {
		const rootDir = createTempRoot('ecopages-dispatch-cleared-build-error');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager } = await startHmrManagerAt(rootDir, 0);

		const dependencyPath = path.join(srcDir, 'dependency.ts');
		fs.writeFileSync(dependencyPath, 'export const dependency = true;\n', 'utf8');
		const otherPath = path.join(srcDir, 'other.script.ts');
		fs.writeFileSync(
			otherPath,
			"import { dependency } from './dependency.ts';\nconsole.log(dependency);\n",
			'utf8',
		);
		const other = await manager.registerScriptEntrypoint(otherPath);
		await manager.tryHandleDevClientRequest(new Request(`http://localhost${other.outputUrl}`));

		const scriptPath = path.join(srcDir, 'cleared.script.ts');
		fs.writeFileSync(scriptPath, 'export const cleared = ;\n', 'utf8');
		const { outputUrl } = await manager.registerScriptEntrypoint(scriptPath);
		await manager.tryHandleDevClientRequest(new Request(`http://localhost${outputUrl}`));
		assert.equal(collectPendingBuildErrors(manager).length, 1);

		await manager.handleFileChanges([change(scriptPath)], { broadcast: false });

		assert.deepEqual(collectPendingBuildErrors(manager), []);
	});

	describe('a broken save of a module an open page runs', () => {
		async function startWithImport(prefix: string) {
			const rootDir = createTempRoot(prefix);
			const srcDir = path.join(rootDir, 'src');
			fs.mkdirSync(srcDir, { recursive: true });
			const started = await startHmrManagerAt(rootDir, 1);
			const { manager, broadcasts } = started;
			const files = { a: path.join(srcDir, 'a.script.ts'), b: path.join(srcDir, 'b.ts') };
			const write = (file: 'a' | 'b', source: string) => fs.writeFileSync(files[file], source, 'utf8');
			write('a', "import { b } from './b.ts';\nexport const a = [b, 1];\n");
			write('b', 'export const b = 1;\nexport const unused = 1;\n');
			const { outputUrl } = await manager.registerScriptEntrypoint(files.a);
			const get = async (url: string) =>
				(await manager.tryHandleDevClientRequest(new Request(new URL(url, 'http://localhost'))))!;
			/** Saves `file` as the watcher does, and returns the events the page got. */
			const save = async (file: 'a' | 'b', source: string) => {
				broadcasts.length = 0;
				write(file, source);
				manager.markFilesChanged([files[file]]);
				await manager.handleFileChanges([files[file]]);
				return broadcasts.map((event) => ({ ...event }));
			};
			const types = (events: ClientBridgeEvent[]) => events.map((event) => event.type);
			return { ...started, get, save, types, outputUrl, files };
		}

		test('sends its error and no update, and an update and no error once it is fixed', async () => {
			const { manager, get, save, types, outputUrl } = await startWithImport('ecopages-dispatch-broken-save');
			await get(outputUrl);

			const broken = await save('a', 'export const a = ;\n');
			assert.deepEqual(types(broken), ['error']);
			assert.match(broken[0]!.message ?? '', /a\.script\.ts/u);
			assert.equal((await get(outputUrl)).status, 200);

			const fixed = await save('a', "import { b } from './b.ts';\nexport const a = [b, 2];\n");
			assert.deepEqual(types(fixed), ['update']);
			assert.match(await (await get(fixed[0]!.moduleUrl!)).text(), /\[b, 2\]/u);
			assert.deepEqual(collectPendingBuildErrors(manager), []);
		});

		test('sends an update for an import that changes while its importer is broken, and the error after it', async () => {
			const { get, save, types, outputUrl } = await startWithImport('ecopages-dispatch-broken-importer');
			await get(outputUrl);
			await save('a', 'export const a = ;\n');

			const events = await save('b', 'export const b = 2;\nexport const unused = 1;\n');

			assert.deepEqual(types(events), ['update', 'error']);
			const importer = await get(events[0]!.moduleUrl!);
			assert.equal(importer.status, 200);
			const imported = /["']([^"']+\/b\.ts\?v=[^"']+)["']/u.exec(await importer.text())?.[1];
			assert.match(await (await get(imported!)).text(), /b = 2/u);
		});

		test('keeps the error of the importer when an import drops the name its last good code reads, and recovers with its fix', async () => {
			const { manager, get, save, types, outputUrl } = await startWithImport('ecopages-dispatch-dropped-export');
			await get(outputUrl);
			await save('a', 'export const a = ;\n');

			const dropped = await save('b', 'export const unused = 1;\n');
			assert.equal(dropped.at(-1)?.type, 'error');
			assert.match(dropped.at(-1)?.message ?? '', /a\.script\.ts/u);
			assert.equal(collectPendingBuildErrors(manager).length, 1);

			const fixed = await save('a', "import { unused } from './b.ts';\nexport const a = unused;\n");
			assert.deepEqual(types(fixed), ['update']);
			assert.equal((await get(fixed[0]!.moduleUrl!)).status, 200);
			assert.deepEqual(collectPendingBuildErrors(manager), []);
		});

		test('sends the error again after an event of another file, which clears the errors a page shows', async () => {
			const { manager, broadcasts, get, save, types, outputUrl } = await startWithImport(
				'ecopages-dispatch-error-stands',
			);
			await get(outputUrl);
			await save('a', 'export const a = ;\n');
			broadcasts.length = 0;

			manager.clientBridge.broadcast({ type: 'css-update', path: '/assets/other.css' });
			await manager.flushBroadcasts();

			assert.deepEqual(types(broadcasts), ['css-update', 'error']);
		});

		test('tells the pages which of several errors ended when the save that ends one updates nothing', async () => {
			const { manager, broadcasts, outputUrl, get } = await startWithImport('ecopages-dispatch-one-of-two');
			await get(outputUrl);
			const [first, second] = ['first.ts', 'second.ts'].map((name) => path.join('/', name));
			manager.reportBuildError(first!, 'first failed');
			await manager.settleBuildErrors();
			assert.deepEqual(
				broadcasts.map(({ type }) => type),
				['error'],
			);

			manager.markFilesChanged([first!]);
			manager.reportBuildError(second!, 'second failed');
			broadcasts.length = 0;
			await manager.settleBuildErrors();
			assert.deepEqual(broadcasts, [{ type: 'errors-changed' }, { type: 'error', message: 'second failed' }]);

			broadcasts.length = 0;
			manager.markFilesChanged([second!]);
			await manager.settleBuildErrors();
			await manager.settleBuildErrors();
			assert.deepEqual(broadcasts, [{ type: 'errors-changed' }]);
		});

		test('tells a page that connected after the error when it ends', async () => {
			const { manager, broadcasts, outputUrl, get, save, files } =
				await startWithImport('ecopages-dispatch-late');
			await get(outputUrl);
			await save('a', 'export const a = ;\n');
			manager.clientBridge.reload();
			await manager.flushBroadcasts();
			assert.equal(collectPendingBuildErrors(manager).length, 1);
			broadcasts.length = 0;

			await manager.settleBuildErrors();
			assert.deepEqual(broadcasts, []);

			fs.writeFileSync(files.a, "import { b } from './b.ts';\nexport const a = [b, 1];\n", 'utf8');
			manager.markFilesChanged([files.a]);
			await manager.settleBuildErrors();
			assert.deepEqual(broadcasts, [{ type: 'errors-changed' }]);
		});

		test('keeps the error of a changed module that still fails, which nothing has read since', async () => {
			const { manager, broadcasts, outputUrl, get, save, files } =
				await startWithImport('ecopages-dispatch-unread');
			await get(outputUrl);
			await save('a', 'export const a = ;\n');
			broadcasts.length = 0;

			manager.markFilesChanged([files.a]);
			await manager.settleBuildErrors();

			assert.deepEqual(broadcasts, []);
		});

		test('keeps an error a Processor reported through the rest of its batch, and ends it with the next', async () => {
			const { manager, broadcasts, files } = await startWithImport('ecopages-dispatch-reported');
			manager.markFilesChanged([files.b]);
			manager.broadcast({ type: 'error', message: 'Processor failed' });
			await manager.settleBuildErrors();
			assert.deepEqual(broadcasts, [{ type: 'error', message: 'Processor failed' }]);

			broadcasts.length = 0;
			manager.markFilesChanged([files.b]);
			await manager.settleBuildErrors();
			assert.deepEqual(broadcasts, [{ type: 'errors-changed' }]);
		});

		test('sends the error of an imported module no browser requested to a browser that connects', async () => {
			const { manager, save } = await startWithImport('ecopages-dispatch-unrequested');
			await save('b', 'export const b = ;\n');
			await manager.registerScriptEntrypoint(
				[...manager.getWatchedFiles().keys()].find((file) => file.endsWith('a.script.ts'))!,
			);

			const errors = collectPendingBuildErrors(manager);

			assert.equal(errors.length, 1);
			assert.match(errors[0]!.message ?? '', /b\.ts/u);
		});
	});

	describe('when a script-change handler throws', () => {
		async function startWithFailingHandler(prefix: string, subscriberCount: number) {
			const rootDir = createTempRoot(prefix);
			const srcDir = path.join(rootDir, 'src');
			fs.mkdirSync(srcDir, { recursive: true });
			const started = await startHmrManagerAt(rootDir, subscriberCount);
			const scriptPath = path.join(srcDir, 'widget.script.ts');
			fs.writeFileSync(scriptPath, 'export const widget = true;\n', 'utf8');
			await started.manager.registerScriptEntrypoint(scriptPath);
			const handler = vi.fn().mockRejectedValueOnce(new Error('widget failed'));
			started.manager.onScriptEntrypointChanged(handler);
			vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			return { ...started, srcDir, scriptPath };
		}

		test('broadcasts its error once', async () => {
			const { manager, broadcasts, scriptPath } = await startWithFailingHandler('ecopages-dispatch-handler', 1);

			await manager.handleFileChanges([scriptPath]);

			assert.deepEqual(
				broadcasts.filter((event) => event.type === 'error'),
				[{ type: 'error', message: 'widget failed' }],
			);
		});

		test('does not broadcast its error when the batch asks not to', async () => {
			const { manager, broadcasts, scriptPath } = await startWithFailingHandler(
				'ecopages-dispatch-handler-silent',
				1,
			);

			await manager.handleFileChanges([scriptPath], { broadcast: false });

			assert.deepEqual(broadcasts, []);
		});

		test('keeps its error for the browser that reconnects after a reload in the same save', async () => {
			const { manager, broadcasts, srcDir, scriptPath } = await startWithFailingHandler(
				'ecopages-dispatch-handler-reload',
				1,
			);
			const cssPath = path.join(srcDir, 'widget.css');
			fs.writeFileSync(cssPath, 'body {}\n', 'utf8');

			await manager.handleFileChanges([scriptPath, cssPath]);

			assert.deepEqual(
				broadcasts.map((event) => event.type),
				['reload', 'error'],
			);
			assert.deepEqual(collectPendingBuildErrors(manager), [{ type: 'error', message: 'widget failed' }]);

			await manager.handleFileChanges([scriptPath], { broadcast: false });

			assert.deepEqual(collectPendingBuildErrors(manager), []);
		});
	});

	test('keeps a strategy error for a browser that connects later, until the file processes again', async () => {
		const rootDir = createTempRoot('ecopages-dispatch-strategy-error');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		const { manager } = await startHmrManagerAt(rootDir, 1);
		const filePath = path.join(srcDir, 'broken.tsx');
		fs.writeFileSync(filePath, 'export const broken = true;\n', 'utf8');
		const fail = vi.fn().mockImplementationOnce(() => {
			throw new Error('broken failed');
		});
		manager.registerStrategy(
			new FakeHmrStrategy(
				HmrStrategyType.INTEGRATION,
				(candidate) => candidate === filePath,
				() => fail() ?? { type: 'none' },
			),
		);
		vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);

		await manager.handleFileChanges([filePath]);
		assert.deepEqual(collectPendingBuildErrors(manager), [{ type: 'error', message: 'broken failed' }]);

		await manager.handleFileChanges([filePath]);
		assert.deepEqual(collectPendingBuildErrors(manager), []);
	});
});
