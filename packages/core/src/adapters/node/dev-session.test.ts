import { createServer } from 'node:http';
import type { WebSocket, WebSocketServer } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { DevSession, disposeDevWebSocketServer, type DevSessionOptions } from './dev-session.ts';

const lifecycle = vi.hoisted(() => {
	const events: string[] = [];
	const gates = new Map<
		string,
		{ promise: Promise<unknown>; resolve: (value?: unknown) => void; reject: (error: unknown) => void }
	>();
	const gate = (name: string) => {
		let entry = gates.get(name);
		if (!entry) {
			let resolve!: (value?: unknown) => void;
			let reject!: (error: unknown) => void;
			const promise = new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			});
			entry = { promise, resolve, reject };
			gates.set(name, entry);
		}
		return entry;
	};
	return { events, gates, gate };
});

vi.mock('../shared/hmr/hmr-manager.ts', () => ({
	HmrManager: class {
		setEnabled() {}
		ensureRuntimeReady() {
			lifecycle.events.push('runtime-started');
			return lifecycle.gate('runtime').promise;
		}
		scanBrowserGraph(entryFiles: readonly string[]) {
			lifecycle.events.push(`scan-started:${entryFiles.join(',')}`);
			return lifecycle.gate('scan').promise;
		}
		async warmupBrowserGraph(scan: unknown) {
			lifecycle.events.push(`warmup:${String(scan)}`);
		}
	},
}));
vi.mock('../shared/runtime/runtime-server-lifecycle.ts', () => ({
	attachHmrToIntegrations: () => lifecycle.events.push('integrations-attached'),
	startDevWarmup: async () => {
		lifecycle.events.push('dev-warmup');
	},
	disposeDevResources: async () => {},
}));
vi.mock('../shared/ws/node-http-websocket-upgrades.ts', () => ({
	attachNodeHttpWebSocketUpgrades: () => lifecycle.events.push('upgrades-attached'),
}));
vi.mock('../../watchers/project-watcher.ts', () => ({
	ProjectWatcher: class {
		async createWatcherSubscription() {
			lifecycle.events.push('watcher-started');
		}
	},
}));
vi.mock('../shared/runtime/dev-static-route-prewarm.ts', () => ({
	startDevStaticRoutePrewarm: async () => {
		lifecycle.events.push('prewarm');
	},
}));

function createSession(): DevSession {
	const appConfig = {
		absolutePaths: { srcDir: '/app/src' },
		devPrewarmPaths: [],
	} as unknown as EcoPagesAppConfig;
	return new DevSession({
		appConfig,
		runtime: {} as DevSessionOptions['runtime'],
		server: createServer(),
		hostPolicy: {} as DevSessionOptions['hostPolicy'],
		requestPipeline: {
			listPageSourceFiles: () => ['/app/src/pages/index.tsx'],
		} as unknown as DevSessionOptions['requestPipeline'],
		websocketHandlers: new Map(),
		configureResponseHandlers: () => lifecycle.events.push('handlers-configured'),
		createWatchRefreshCallback: () => async () => {},
	});
}

/** Lets every already-resolved promise continuation run. */
async function settle(): Promise<void> {
	await new Promise<void>((resolve) => setImmediate(resolve));
}

afterEach(() => {
	lifecycle.events.length = 0;
	lifecycle.gates.clear();
});

describe('DevSession.start', () => {
	it('scans the browser graph while the runtime builds and holds readiness until the graph is built', async () => {
		const session = createSession();
		let started = false;
		const start = session.start().then(() => {
			started = true;
		});

		await settle();
		expect(lifecycle.events).toEqual([
			'runtime-started',
			expect.stringMatching(/^scan-started:.*pages\/index\.tsx/u),
		]);

		lifecycle.gate('runtime').resolve(true);
		await settle();
		expect(lifecycle.events).not.toContain('integrations-attached');
		expect(started).toBe(false);

		lifecycle.gate('scan').resolve('scan-result');
		await start;

		expect(lifecycle.events.slice(2)).toEqual([
			'upgrades-attached',
			'integrations-attached',
			'warmup:scan-result',
			'dev-warmup',
			'handlers-configured',
			'watcher-started',
			'prewarm',
		]);
	});

	it('does not wait for the runtime when the scan finishes first', async () => {
		const session = createSession();
		const start = session.start();

		lifecycle.gate('scan').resolve('scan-result');
		await settle();
		expect(lifecycle.events).not.toContain('warmup:scan-result');

		lifecycle.gate('runtime').resolve(true);
		await start;
		expect(lifecycle.events).toContain('warmup:scan-result');
	});

	it('fails the start with the scan error and leaves no unhandled rejection when the runtime also fails', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		try {
			const session = createSession();
			const start = session.start();
			const failure = expect(start).rejects.toThrow('runtime failed');

			lifecycle.gate('runtime').reject(new Error('runtime failed'));
			await failure;
			lifecycle.gate('scan').reject(new Error('scan failed'));
			await settle();

			expect(lifecycle.events).not.toContain('integrations-attached');
			expect(unhandled).not.toHaveBeenCalled();
		} finally {
			process.off('unhandledRejection', unhandled);
		}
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
