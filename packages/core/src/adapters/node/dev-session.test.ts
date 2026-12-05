import { createServer } from 'node:http';
import { path } from '@ecopages/file-system/path';
import type { WebSocket, WebSocketServer } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig, IHmrManager } from '../../config/internal-types.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { installFakeFileSystemWatch } from '../../watchers/project-watcher.test-helpers.ts';
import { DevSession, disposeDevWebSocketServer, type DevSessionOptions } from './dev-session.ts';

const lifecycle = vi.hoisted(() => {
	const events: string[] = [];
	let release!: () => void;
	const graphBuilt = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { events, graphBuilt, release, hmr: undefined as unknown };
});

vi.mock('../shared/hmr/hmr-manager.ts', async () => {
	const { createMockHmrManager } = await import('../../watchers/project-watcher.test-helpers.ts');
	return {
		HmrManager: class {
			constructor() {
				const hmr = createMockHmrManager() as unknown as Record<string, unknown>;
				hmr.ensureRuntimeReady = async () => true;
				hmr.warmupBrowserGraph = async () => {
					lifecycle.events.push('graph-build-started');
					await lifecycle.graphBuilt;
					lifecycle.events.push('graph-build-finished');
				};
				hmr.sendPendingBuildErrors = () => {};
				lifecycle.hmr = hmr;
				return hmr as object;
			}
		},
	};
});
vi.mock('../shared/runtime/runtime-server-lifecycle.ts', () => ({
	attachHmrToIntegrations: () => {},
	startDevWarmup: async () => {
		lifecycle.events.push('integrations-warmed');
	},
	disposeDevResources: async (options: { projectWatcher?: { close(): Promise<void> } }) => {
		await options.projectWatcher?.close();
	},
}));
vi.mock('../shared/ws/node-http-websocket-upgrades.ts', () => ({
	attachNodeHttpWebSocketUpgrades: () => {},
}));
vi.mock('../shared/runtime/dev-static-route-prewarm.ts', () => ({
	startDevStaticRoutePrewarm: async () => {},
}));

async function createSession(appConfig: EcoPagesAppConfig): Promise<DevSession> {
	return new DevSession({
		appConfig,
		runtime: requireAppRuntime(appConfig),
		server: createServer(),
		hostPolicy: {} as DevSessionOptions['hostPolicy'],
		requestPipeline: {} as unknown as DevSessionOptions['requestPipeline'],
		websocketHandlers: new Map(),
		configureResponseHandlers: () => lifecycle.events.push('handlers-configured'),
		createWatchRefreshCallback: () => async () => {},
	});
}

describe('DevSession.start', () => {
	beforeEach(() => {
		vi.stubEnv('ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS', '0');
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		lifecycle.events.length = 0;
	});

	it("sets up the Integrations, then subscribes to the filesystem from the dev server graph's start while the vendor graph builds, and processes an edit that lands during the build", async () => {
		const fake = installFakeFileSystemWatch();
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const graphStartedAt = performance.timeOrigin + performance.now();
		requireAppRuntime(appConfig).devServerGraph = {
			startedAt: graphStartedAt,
			restartsOn: () => false,
			markDirty: vi.fn(),
		} as never;
		const session = await createSession(appConfig);
		let started = false;
		const start = session.start().then(() => {
			started = true;
		});

		await vi.waitFor(() => {
			expect(lifecycle.events).toEqual(['integrations-warmed', 'graph-build-started']);
			expect(fake.watch).toHaveBeenCalledOnce();
		});
		expect(started).toBe(false);
		expect(fake.watch.mock.calls[0]?.[1]).toMatchObject({ modifiedSince: graphStartedAt });

		const editedFile = path.join(appConfig.absolutePaths.pagesDir, 'about.tsx');
		await fake.emit('change', editedFile);
		const hmr = lifecycle.hmr as IHmrManager;
		expect(hmr.handleFileChanges).toHaveBeenCalledWith([editedFile], expect.anything());
		expect(started).toBe(false);

		lifecycle.release();
		await start;

		expect(lifecycle.events).toEqual([
			'integrations-warmed',
			'graph-build-started',
			'graph-build-finished',
			'handlers-configured',
		]);
		await session.dispose();
	});
});

describe('disposeDevWebSocketServer', () => {
	it('terminates connected clients before closing the server', async () => {
		const events: string[] = [];
		const client = {
			terminate: vi.fn(() => events.push('terminate')),
		} as unknown as WebSocket;
		const close = vi.fn((callback: (error?: Error) => void) => {
			events.push('close');
			callback();
		});
		const websocketServer = {
			clients: new Set([client]),
			close,
		} as unknown as WebSocketServer;

		await disposeDevWebSocketServer(websocketServer);

		expect(events).toEqual(['terminate', 'close']);
		expect(client.terminate).toHaveBeenCalledOnce();
		expect(close).toHaveBeenCalledOnce();
	});
});
