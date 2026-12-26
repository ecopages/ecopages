import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { path } from '@ecopages/file-system/path';
import { WebSocket, type WebSocketServer } from 'npm-ws';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { EcoPagesAppConfig, IHmrManager } from '../../config/internal-types.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { HEARTBEAT_INTERVAL_MS } from '../shared/ws/websocket-heartbeat.ts';
import type { NodeHttpWebSocketUpgradePreflight } from '../shared/ws/node-http-websocket-upgrades.ts';
import { installFakeFileSystemWatch } from '../../watchers/project-watcher.test-helpers.ts';
import { DevSession, disposeDevWebSocketServer, type DevSessionOptions } from './dev-session.ts';

const lifecycle = vi.hoisted(() => {
	const events: string[] = [];
	let release!: () => void;
	const graphBuilt = new Promise<void>((resolve) => {
		release = resolve;
	});
	return {
		events,
		graphBuilt,
		release,
		hmr: undefined as unknown,
		preflight: undefined as unknown,
		maxMessageSize: undefined as unknown,
	};
});

vi.mock('../shared/hmr/hmr-manager.ts', async () => {
	const { createMockHmrManager } = await import('../../watchers/project-watcher.test-helpers.ts');
	return {
		HmrManager: class {
			constructor() {
				const hmr = createMockHmrManager() as unknown as Record<string, unknown>;
				hmr.ensureRuntimeReady = async () => {
					lifecycle.events.push('runtime-urls-resolved');
					return true;
				};
				hmr.warmupBrowserGraph = async () => {
					lifecycle.events.push('graph-build-started');
					await lifecycle.graphBuilt;
					lifecycle.events.push('graph-build-finished');
				};
				hmr.sendPendingBuildErrors = () => {};
				hmr.greetClient = () => {};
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
	attachNodeHttpWebSocketUpgrades: (_server: unknown, options: { preflight: unknown; maxMessageSize: unknown }) => {
		lifecycle.preflight = options.preflight;
		lifecycle.maxMessageSize = options.maxMessageSize;
	},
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

	it('sets up the Integrations, then subscribes to the filesystem while the vendor graph builds and processes an edit that lands during the build', async () => {
		const fake = installFakeFileSystemWatch();
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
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
		expect(fake.watch.mock.calls[0]?.[1]).toMatchObject({ modifiedSince: performance.timeOrigin });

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
			'runtime-urls-resolved',
			'handlers-configured',
		]);
		await session.dispose();
	});
});

describe('the hot-update socket', () => {
	async function connect(options?: { autoPong: boolean }) {
		installFakeFileSystemWatch();
		const session = await createSession(await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') }));
		lifecycle.release();
		await session.start();
		const server = createServer();
		server.on('upgrade', lifecycle.preflight as NodeHttpWebSocketUpgradePreflight);
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const client = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/_hmr`, options);
		client.on('error', () => {});
		onTestFinished(async () => {
			client.terminate();
			await session.dispose();
			await new Promise((resolve) => server.close(resolve));
		});
		await once(client, 'open');
		return { client, session };
	}

	it('hands the app routes the configured message limit', async () => {
		await connect();

		expect(lifecycle.maxMessageSize).toBe(1024 * 1024);
	});

	it('closes a client that sends more than 64 KiB with 1009', async () => {
		const { client } = await connect();
		const closed = once(client, 'close');

		client.send(new Uint8Array(64 * 1024 + 1));

		expect((await closed)[0]).toBe(1009);
	});

	it('terminates a client that answers no ping, and stops pinging once disposed', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		onTestFinished(() => void vi.useRealTimers());
		const { client, session } = await connect({ autoPong: false });
		const closed = once(client, 'close');
		const pinged = once(client, 'ping');

		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
		await pinged;
		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);

		expect((await closed)[0]).toBe(1006);
		await session.dispose();
		expect(vi.getTimerCount()).toBe(0);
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
