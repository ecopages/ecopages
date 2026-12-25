import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Server as NodeHttpServer } from 'node:http';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { test, vi } from 'vitest';
import { appLogger } from '../../../global/app-logger.ts';
import * as appBuildManifestRuntime from '../../../build/app-build-manifest-runtime.ts';
import { attachHmrToIntegrations, disposeDevResources, startDevWarmup } from './runtime-server-lifecycle.ts';
import type { IHmrManager } from '../../../config/internal-types.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import type { IntegrationRuntimeContext } from '../../../plugins/integration-plugin.ts';
import { finalizeEcoPagesConfig } from '../../../config/assembly/finalize-config.ts';
import { HtmlPagesPlugin } from '../../../html-pages/html-pages.plugin.ts';
import { EcopagesApp } from '../../node/create-app.ts';
import type { RuntimeHost } from '../../node/runtime-host.ts';
import { TestIntegrationPlugin, testIntegrationConfig } from '../../../__fixtures__/test-integration.ts';
import { StringMarkupRenderer } from '../../../route-renderer/orchestration/string-markup-renderer.ts';
import type { IntegrationRendererRenderOptions } from '../../../types/contracts.ts';
import { MemoryCacheStore } from '../../../page-cache/memory-cache-store.ts';
import { attachDevServerGraph } from '../../../build/server/dev-server-graph.test-helpers.ts';
import { createDevHost } from '../../../dev.ts';

test('a failed cleanup step still tears down Integrations and allows setup again', async () => {
	const events: string[] = [];
	class ResourceIntegration extends HtmlPagesPlugin {
		override async setup(): Promise<void> {
			events.push('setup');
		}
		override async teardown(): Promise<void> {
			events.push('teardown');
		}
	}
	const appConfig = await finalizeEcoPagesConfig({ rootDir: '/project', integrations: [new ResourceIntegration()] });
	await startDevWarmup({ appConfig });
	await assert.rejects(
		disposeDevResources({
			appConfig,
			bridge: {
				destroy() {
					throw new Error('bridge destroy failed');
				},
			},
		}),
		/bridge destroy failed/,
	);
	await startDevWarmup({ appConfig });
	assert.deepEqual(events, ['setup', 'teardown', 'setup']);
});

test('several failed cleanup steps reject with every error', async () => {
	class FailingTeardown extends HtmlPagesPlugin {
		override async setup(): Promise<void> {}
		override async teardown(): Promise<void> {
			throw new Error('teardown failed');
		}
	}
	const appConfig = await finalizeEcoPagesConfig({ rootDir: '/project', integrations: [new FailingTeardown()] });
	await startDevWarmup({ appConfig });
	await assert.rejects(
		disposeDevResources({
			appConfig,
			bridge: {
				destroy() {
					throw new Error('bridge destroy failed');
				},
			},
		}),
		(error: unknown) => {
			assert.ok(error instanceof AggregateError);
			assert.deepEqual(
				error.errors.map((cause: Error) => cause.message),
				['bridge destroy failed', 'teardown failed'],
			);
			return true;
		},
	);
});

test('the next start attaches the new HMR manager after shutdown', async () => {
	const attached: unknown[] = [];
	class HmrIntegration extends HtmlPagesPlugin {
		override hmr({ runtime }: IntegrationRuntimeContext): void {
			attached.push(runtime.build!.hmr);
		}
	}
	const appConfig = await finalizeEcoPagesConfig({ rootDir: '/project', integrations: [new HmrIntegration()] });
	const runtime = requireAppRuntime(appConfig);
	const firstManager = { stop: async () => {} } as unknown as IHmrManager;
	const secondManager = { stop: async () => {} } as unknown as IHmrManager;
	runtime.build!.hmr = firstManager;
	attachHmrToIntegrations(appConfig);
	attachHmrToIntegrations(appConfig);
	await disposeDevResources({
		appConfig,
	});
	runtime.build!.hmr = secondManager;
	attachHmrToIntegrations(appConfig);
	assert.equal(attached.length, 2);
	assert.equal(attached[0], firstManager);
	assert.equal(attached[1], secondManager);
});

test('an Integration setup still in flight finishes before teardown', async () => {
	const events: string[] = [];
	let finishSetup!: () => void;
	const setupGate = new Promise<void>((resolve) => {
		finishSetup = resolve;
	});
	class SlowSetup extends HtmlPagesPlugin {
		override async setup(): Promise<void> {
			await setupGate;
			events.push('setup');
		}
		override async teardown(): Promise<void> {
			events.push('teardown');
		}
	}
	const appConfig = await finalizeEcoPagesConfig({ rootDir: '/project', integrations: [new SlowSetup()] });
	const warmup = startDevWarmup({ appConfig });
	const disposal = disposeDevResources({
		appConfig,
	});
	await new Promise<void>((resolve) => setImmediate(resolve));
	finishSetup();
	await Promise.all([warmup, disposal]);
	assert.deepEqual(events, ['setup', 'teardown']);
});

test('a failed Integration teardown still lets the next startup run setup', async () => {
	let setups = 0;
	class FlakyTeardown extends HtmlPagesPlugin {
		override async setup(): Promise<void> {
			setups += 1;
		}
		override async teardown(): Promise<void> {
			throw new Error('teardown failed');
		}
	}
	const appConfig = await finalizeEcoPagesConfig({ rootDir: '/project', integrations: [new FlakyTeardown()] });
	await startDevWarmup({ appConfig });
	assert.equal(setups, 1);
	await assert.rejects(
		disposeDevResources({
			appConfig,
		}),
		/teardown failed/,
	);
	await startDevWarmup({ appConfig });
	assert.equal(setups, 2);
});

/** A configured Integration stub whose global-script resolution is recorded. */
function warmupIntegration(name: string) {
	return { name, refreshResolvedIntegrationDependencies: vi.fn(async () => undefined) };
}

test('startDevWarmup activates every configured integration', async () => {
	const ensureSpy = vi.spyOn(appBuildManifestRuntime, 'ensureIntegrationRuntimeReady').mockResolvedValue(undefined);
	const appConfig = { integrations: [warmupIntegration('react'), warmupIntegration('lit')] } as any;

	await startDevWarmup({
		appConfig,
	});

	assert.deepEqual(
		ensureSpy.mock.calls.map(([options]) => options.integrationName),
		['react', 'lit'],
	);

	ensureSpy.mockRestore();
});

test('an Integration whose setup failed at warmup resolves its global scripts once a request activates it', async () => {
	let setupCalls = 0;
	class FlakyIntegration extends HtmlPagesPlugin {
		override async setup(context: IntegrationRuntimeContext): Promise<void> {
			setupCalls += 1;
			if (setupCalls === 1) throw new Error('first setup failed');
			await super.setup(context);
		}
	}
	const integration = new FlakyIntegration();
	const refresh = vi.spyOn(integration, 'refreshResolvedIntegrationDependencies').mockResolvedValue(undefined);
	const errorSpy = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
	const appConfig = await finalizeEcoPagesConfig({ rootDir: '/project', integrations: [integration] });

	await startDevWarmup({ appConfig });
	assert.equal(refresh.mock.calls.length, 0);

	await appBuildManifestRuntime.ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });
	await appBuildManifestRuntime.ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });

	assert.equal(setupCalls, 2);
	assert.equal(refresh.mock.calls.length, 1);
	errorSpy.mockRestore();
});

test('startDevWarmup logs failures without throwing', async () => {
	const prewarmError = new Error('prewarm failed');
	const ensureSpy = vi
		.spyOn(appBuildManifestRuntime, 'ensureIntegrationRuntimeReady')
		.mockRejectedValue(prewarmError);
	const errorSpy = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);

	const appConfig = {
		integrations: [warmupIntegration('react')],
	} as any;

	await startDevWarmup({
		appConfig,
	});

	assert.equal(errorSpy.mock.calls.length, 1);

	assert.match(String(errorSpy.mock.calls[0]?.[0]), /Failed to prewarm Integration "react"/);
	assert.ok(String(errorSpy.mock.calls[0]?.[0]).includes(prewarmError.stack ?? 'prewarm failed'));

	ensureSpy.mockRestore();
	errorSpy.mockRestore();
});

test('startDevWarmup waits for every Integration setup attempt to settle', async () => {
	let finishSlowSetup!: () => void;
	const slowSetup = new Promise<void>((resolve) => {
		finishSlowSetup = resolve;
	});
	const failure = new Error('first setup failed');
	const ensureSpy = vi
		.spyOn(appBuildManifestRuntime, 'ensureIntegrationRuntimeReady')
		.mockImplementation(async ({ integrationName }) => {
			if (integrationName === 'first') throw failure;
			await slowSetup;
		});
	const errorSpy = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
	const appConfig = {
		integrations: [warmupIntegration('first'), warmupIntegration('slow')],
	} as any;

	let warmupFinished = false;
	const warmup = startDevWarmup({ appConfig }).then(() => {
		warmupFinished = true;
	});
	await new Promise<void>((resolve) => setImmediate(resolve));

	assert.equal(warmupFinished, false);
	finishSlowSetup();
	await warmup;

	assert.equal(warmupFinished, true);
	assert.equal(errorSpy.mock.calls.length, 1);
	assert.ok(String(errorSpy.mock.calls[0]?.[0]).includes(failure.stack ?? failure.message));

	ensureSpy.mockRestore();
	errorSpy.mockRestore();
});

/** An app that rebuilds its stale page in the background until `finishRender()` is called. */
async function rebuildingApp() {
	const shutdownEvents: string[] = [];
	let tornDown = false;
	let renderedAgainstTornDown = false;
	let finishRender!: () => void;
	const renderGate = new Promise<void>((resolve) => {
		finishRender = resolve;
	});
	let markRenderStarted!: () => void;
	const renderStarted = new Promise<void>((resolve) => {
		markRenderStarted = resolve;
	});

	class GatedRenderer extends StringMarkupRenderer {
		name = 'gated';
		override async getHtmlTemplate() {
			return ({ children }: { children?: unknown }) =>
				`<!DOCTYPE html><html><body>${String(children ?? '')}</body></html>`;
		}
		override async render(options: IntegrationRendererRenderOptions) {
			markRenderStarted();
			await renderGate;
			if (tornDown) {
				renderedAgainstTornDown = true;
			}
			const body = await super.render(options);
			shutdownEvents.push('render finished');
			return body;
		}
	}

	class GatedIntegration extends TestIntegrationPlugin {
		constructor() {
			super(testIntegrationConfig({ name: 'gated', extensions: ['.gated.ts'], renderer: GatedRenderer }));
		}

		override async teardown(): Promise<void> {
			tornDown = true;
			shutdownEvents.push('teardown');
		}
	}

	const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-isr-shutdown-')));
	const pagesDir = path.join(rootDir, 'src', 'pages');
	fs.mkdirSync(pagesDir, { recursive: true });
	fs.writeFileSync(
		path.join(pagesDir, 'index.gated.ts'),
		[
			'export default Object.assign(',
			'	() => `<p>fresh</p>`,',
			'	{',
			'		config: { integration: "gated", identity: { id: "gated", file: "src/pages/index.gated.ts", integration: "gated", defaultPage: true } },',
			'		cache: { revalidate: 60 },',
			'	},',
			');',
		].join('\n'),
	);

	const store = new MemoryCacheStore();
	const revalidateStrategy = { revalidate: 60 };
	await store.set('/', {
		html: '<html>stale</html>',
		createdAt: Date.now() - 120000,
		revalidateAfter: Date.now() - 60000,
		tags: [],
		strategy: revalidateStrategy,
	});

	const appConfig = await finalizeEcoPagesConfig({
		rootDir,
		integrations: [new GatedIntegration()],
		cache: { enabled: true },
	});
	await attachDevServerGraph(appConfig);
	const runtimeHost: RuntimeHost = {
		start: vi.fn().mockResolvedValue({} as NodeHttpServer),
		stop: vi.fn().mockResolvedValue(undefined),
		getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
	};
	const app = new EcopagesApp(
		{
			appConfig,
			cliArgs: {
				preview: false,
				build: false,
				start: true,
				dev: false,
				serveOnly: false,
				keepGoing: false,
			},
			host: createDevHost(),
			cacheStore: store,
		},
		{ runtimeHost },
	);

	const response = await app.fetch(new Request('http://localhost:3000/'));
	assert.equal(response.headers.get('x-cache'), 'STALE');
	assert.equal(await response.text(), '<html>stale</html>');
	await renderStarted;

	return {
		app,
		shutdownEvents,
		finishRender,
		renderedAgainstTornDown: () => renderedAgainstTornDown,
		async release() {
			finishRender();
			await app.stop();
			fs.rmSync(rootDir, { recursive: true, force: true });
		},
	};
}

test('A regeneration in progress when the app stops', async () => {
	const { app, shutdownEvents, finishRender, renderedAgainstTornDown, release } = await rebuildingApp();
	try {
		let stopped = false;
		const stopping = app.stop().then(() => {
			stopped = true;
		});
		await new Promise<void>((resolve) => setImmediate(resolve));
		assert.equal(stopped, false);
		assert.deepEqual(shutdownEvents, []);

		finishRender();
		await stopping;
		assert.deepEqual(shutdownEvents, ['render finished', 'teardown']);
		assert.equal(renderedAgainstTornDown(), false);
	} finally {
		await release();
	}
});

test('a regeneration that hangs holds the stop up for 6 seconds only, not again in the teardown', async () => {
	const { app, shutdownEvents, release } = await rebuildingApp();
	try {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
		const stopping = app.stop().then(
			() => 'stopped',
			(error: Error) => error.message,
		);
		await vi.advanceTimersByTimeAsync(5_999);
		assert.deepEqual(shutdownEvents, []);
		await vi.advanceTimersByTimeAsync(3_001);
		assert.equal(await stopping, 'stopped');
		assert.deepEqual(shutdownEvents, ['teardown']);
	} finally {
		vi.useRealTimers();
		await release();
	}
});
