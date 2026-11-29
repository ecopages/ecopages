import fs from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { DEV_TRANSFORM_URL_PREFIX } from '../../dev/transform-server/dev-transform-url.ts';
import { HMR_RUNTIME_WORK_DIR_SEGMENT } from '../../hmr/hmr-runtime-paths.ts';
import { HmrManager } from '../../adapters/shared/hmr/hmr-manager.ts';
import type { ClientBridgeEvent } from '../../types/contracts.ts';
import { resolveInternalWorkDir } from '../../utils/resolve-work-dir.ts';

const tempRoots: string[] = [];

function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

async function readDevTransformModule(manager: HmrManager, entrypointPath: string): Promise<string | undefined> {
	const outputUrl = manager.getRegisteredEntrypoints().get(path.resolve(entrypointPath))?.outputUrl;
	if (!outputUrl) {
		return undefined;
	}

	const response = await manager.tryHandleDevClientRequest(new Request(`http://localhost${outputUrl}`));
	if (!response?.ok) {
		return undefined;
	}

	return response.text();
}

describe('JsHmrStrategy integration', () => {
	it('rebuilds a registered script entrypoint on source change', async () => {
		const rootDir = createTempRoot('js-hmr-integration');
		const componentsDir = path.join(rootDir, 'src', 'components', 'script-hmr');
		fs.mkdirSync(componentsDir, { recursive: true });

		const entrypointPath = path.join(componentsDir, 'widget.script.tsx');
		const writeMarker = (marker: string) => {
			fs.writeFileSync(
				entrypointPath,
				`export const marker = ${JSON.stringify(marker)};\nconsole.log(${JSON.stringify(marker)});\n`,
				'utf8',
			);
		};

		writeMarker('BASELINE');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		config.templatesExt = ['.eco.tsx'];

		const broadcasts: ClientBridgeEvent[] = [];
		using manager = new HmrManager({
			appConfig: config,
			bridge: {
				subscriberCount: 1,
				broadcast: (event: ClientBridgeEvent) => {
					broadcasts.push(event);
				},
			} as never,
		});

		manager.setEnabled(true);

		await manager.registerScriptEntrypoint(entrypointPath);

		expect(manager.getWatchedFiles().has(path.resolve(entrypointPath))).toBe(true);
		expect(manager.getRegisteredEntrypoints().get(path.resolve(entrypointPath))?.outputUrl).toBe(
			`${DEV_TRANSFORM_URL_PREFIX}/components/script-hmr/widget.script.js`,
		);

		const legacyOutputPath = path.join(
			resolveInternalWorkDir(config),
			'assets',
			HMR_RUNTIME_WORK_DIR_SEGMENT,
			'components',
			'script-hmr',
			'widget.script.js',
		);
		expect(fs.existsSync(legacyOutputPath)).toBe(false);

		expect(await readDevTransformModule(manager, entrypointPath)).toContain('BASELINE');

		writeMarker('UPDATED');
		broadcasts.length = 0;
		await manager.handleFileChanges([entrypointPath]);

		expect(broadcasts.length).toBeGreaterThan(0);
		expect(await readDevTransformModule(manager, entrypointPath)).toContain('UPDATED');
		expect(broadcasts.some((event) => event.type === 'reload' || event.type === 'update')).toBe(true);
	});

	it('rebuilds a registered script entrypoint when a module it imports changes', async () => {
		const rootDir = createTempRoot('js-hmr-dependency');
		const componentsDir = path.join(rootDir, 'src', 'components');
		fs.mkdirSync(componentsDir, { recursive: true });
		const entrypointPath = path.join(componentsDir, 'widget.script.ts');
		const dependencyPath = path.join(componentsDir, 'shared.ts');
		fs.writeFileSync(dependencyPath, 'export const marker = "BASELINE";\n', 'utf8');
		fs.writeFileSync(entrypointPath, 'import { marker } from "./shared";\nconsole.log(marker);\n', 'utf8');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const broadcasts: ClientBridgeEvent[] = [];
		using manager = new HmrManager({
			appConfig: config,
			bridge: { subscriberCount: 1, broadcast: (event: ClientBridgeEvent) => broadcasts.push(event) } as never,
		});
		manager.setEnabled(true);

		await manager.registerScriptEntrypoint(entrypointPath);
		const baseline = await readDevTransformModule(manager, entrypointPath);

		fs.writeFileSync(dependencyPath, 'export const marker = "UPDATED";\n', 'utf8');
		await manager.handleFileChanges([dependencyPath]);

		expect(broadcasts).toEqual([
			{
				type: 'update',
				path: `${DEV_TRANSFORM_URL_PREFIX}/components/widget.script.js`,
				timestamp: expect.any(Number),
			},
		]);
		expect(await readDevTransformModule(manager, entrypointPath)).not.toBe(baseline);
	});

	it('updates an importing script when its JSON dependency changes', async () => {
		const rootDir = createTempRoot('js-hmr-json');
		const script = path.join(rootDir, 'src/widget.script.ts');
		const data = path.join(rootDir, 'src/value.json');
		fileSystem.write(script, 'export { default } from "./value.json";');
		fileSystem.write(data, '{"count":1}');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const events: ClientBridgeEvent[] = [];
		using manager = new HmrManager({
			appConfig: config,
			bridge: {
				subscriberCount: 1,
				broadcast: (event) => events.push(event),
				reload: () => {},
				cssUpdate: () => {},
				update: () => {},
				error: () => {},
			},
		});
		manager.setEnabled(true);

		await manager.registerScriptEntrypoint(script);
		const before = await readDevTransformModule(manager, script);
		fileSystem.write(data, '{"count":2}');
		await manager.handleFileChanges([data]);

		expect(events).toEqual([
			expect.objectContaining({
				type: 'update',
				path: `${DEV_TRANSFORM_URL_PREFIX}/widget.script.js`,
			}),
		]);
		expect(await readDevTransformModule(manager, script)).not.toBe(before);
	});

	it('rebuilds a registered script entrypoint without server-importing it', async () => {
		const rootDir = createTempRoot('js-hmr-browser-script');
		const layoutsDir = path.join(rootDir, 'src', 'layouts', 'base-layout');
		fs.mkdirSync(layoutsDir, { recursive: true });

		const entrypointPath = path.join(layoutsDir, 'base-layout.script.ts');
		const writeMarker = (marker: string) => {
			fs.writeFileSync(
				entrypointPath,
				`const marker = ${JSON.stringify(marker)};\nif (typeof document !== 'undefined') {\n  document.documentElement.dataset.baseLayoutScript = marker;\n}\n`,
				'utf8',
			);
		};

		writeMarker('BASELINE');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const broadcasts: ClientBridgeEvent[] = [];
		let importCalls = 0;
		requireAppRuntime(config).moduleLoader = {
			importModule: async () => {
				importCalls += 1;
				throw new Error('browser-only registered scripts must not be server-imported');
			},
			invalidateDevelopmentGraph: () => undefined,
			getDevelopmentGeneration: () => 0,
		} as never;

		using manager = new HmrManager({
			appConfig: config,
			bridge: {
				subscriberCount: 1,
				broadcast: (event: ClientBridgeEvent) => {
					broadcasts.push(event);
				},
			} as never,
		});

		manager.setEnabled(true);

		await manager.registerScriptEntrypoint(entrypointPath);

		expect(manager.getRegisteredEntrypoints().get(path.resolve(entrypointPath))?.outputUrl).toBe(
			`${DEV_TRANSFORM_URL_PREFIX}/layouts/base-layout/base-layout.script.js`,
		);

		const legacyOutputPath = path.join(
			resolveInternalWorkDir(config),
			'assets',
			HMR_RUNTIME_WORK_DIR_SEGMENT,
			'layouts',
			'base-layout',
			'base-layout.script.js',
		);
		expect(fs.existsSync(legacyOutputPath)).toBe(false);
		expect(await readDevTransformModule(manager, entrypointPath)).toContain('BASELINE');

		writeMarker('UPDATED');
		broadcasts.length = 0;
		await manager.handleFileChanges([entrypointPath]);

		expect(importCalls).toBe(0);
		expect(broadcasts.some((event) => event.type === 'update')).toBe(true);
		expect(broadcasts.some((event) => event.type === 'reload')).toBe(false);
		expect(broadcasts.length).toBeGreaterThan(0);
		expect(await readDevTransformModule(manager, entrypointPath)).toContain('UPDATED');
	});

	it('broadcasts reload for registered .script.tsx entrypoint edits', async () => {
		const rootDir = createTempRoot('js-hmr-script-tsx-reload');
		const componentsDir = path.join(rootDir, 'src', 'components', 'script-hmr');
		fs.mkdirSync(componentsDir, { recursive: true });

		const entrypointPath = path.join(componentsDir, 'widget.script.tsx');
		fs.writeFileSync(entrypointPath, `export const marker = "BASELINE";\nconsole.log("BASELINE");\n`, 'utf8');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const broadcasts: ClientBridgeEvent[] = [];
		using manager = new HmrManager({
			appConfig: config,
			bridge: {
				subscriberCount: 1,
				broadcast: (event: ClientBridgeEvent) => {
					broadcasts.push(event);
				},
			} as never,
		});
		manager.onScriptEntrypointChanged(() => true);

		manager.setEnabled(true);

		await manager.registerScriptEntrypoint(entrypointPath);
		broadcasts.length = 0;

		fs.writeFileSync(entrypointPath, `export const marker = "UPDATED";\nconsole.log("UPDATED");\n`, 'utf8');
		await manager.handleFileChanges([entrypointPath]);

		expect(broadcasts).toEqual([{ type: 'reload' }]);
	});
});
