import assert from 'node:assert/strict';
import type { Server as NodeHttpServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appLogger } from '../global/app-logger.ts';
import { createApp } from './create-app.ts';
import { EcopagesApp } from './node/create-app.ts';
import type { NodeServerAdapter } from './node/server-adapter.ts';
import type { RuntimeHost } from './node/runtime-host.ts';

function disposalAppConfig() {
	return { appRuntime: { origin: 'http://localhost:3000', hmr: null } } as never;
}

const defaultCliArgs = {
	preview: false,
	build: false,
	start: true,
	dev: false,
	serveOnly: false,
	keepGoing: false,
	port: undefined,
	hostname: undefined,
};

function createMockServerAdapter(dispose = vi.fn().mockResolvedValue(undefined)) {
	return {
		initialize: async () => {},
		getServerOptions: () => ({ port: 3000, hostname: 'localhost' }),
		completeInitialization: async () => {},
		handleRequest: async () => new Response(null, { status: 204 }),
		buildStatic: async () => {},
		servePreviewOnly: async () => {},
		applyBoundPort: () => {},
		listStaticGenerationRoutes: async () => [],
		dispose,
	} as unknown as NodeServerAdapter;
}

function createTestApp(runtimeHost: RuntimeHost, createServerAdapter: () => Promise<NodeServerAdapter>): EcopagesApp {
	return new EcopagesApp(
		{ appConfig: disposalAppConfig(), cliArgs: defaultCliArgs },
		{ runtimeHost, createServerAdapter },
	);
}

/** An app started from a build, which handles the stop signals. */
function createSignalApp(runtimeHost: RuntimeHost, adapter: NodeServerAdapter): EcopagesApp {
	return new EcopagesApp(
		{ appConfig: disposalAppConfig(), cliArgs: defaultCliArgs, serverBundleDir: '/app/dist/server' },
		{ runtimeHost, createServerAdapter: async () => adapter },
	);
}

describe('createApp async disposal', () => {
	it('cleans up with await using at scope exit', async () => {
		const app = await createApp({ appConfig: {} as never });
		const stopSpy = vi.spyOn(app, 'stop').mockResolvedValue(undefined);

		await (async () => {
			await using disposableApp = app;
			expect(disposableApp).toBe(app);
		})();

		expect(stopSpy).toHaveBeenCalledTimes(1);
		expect(stopSpy).toHaveBeenCalledWith(true);
	});
});

describe('EcopagesApp disposal', () => {
	it('stops the runtime host once and disposes adapter resources', async () => {
		const server = { id: 'node-server' } as unknown as NodeHttpServer;
		const runtimeStop = vi.fn().mockResolvedValue(undefined);
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValue(server),
			stop: runtimeStop,
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const dispose = vi.fn().mockResolvedValue(undefined);
		const app = createTestApp(runtimeHost, async () => createMockServerAdapter(dispose));

		await app.start();
		await app.stop();
		await app.stop();

		expect(runtimeStop).toHaveBeenCalledTimes(1);
		expect(runtimeStop).toHaveBeenCalledWith(server, { drainResponsesForMs: 0 });
		expect(dispose).toHaveBeenCalledTimes(1);
	});

	it('cleans up with await using', async () => {
		const server = { id: 'node-server' } as unknown as NodeHttpServer;
		const runtimeStop = vi.fn().mockResolvedValue(undefined);
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValue(server),
			stop: runtimeStop,
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const dispose = vi.fn().mockResolvedValue(undefined);
		const app = createTestApp(runtimeHost, async () => createMockServerAdapter(dispose));
		await app.start();

		await (async () => {
			await using disposableApp = app;
			assert.equal(disposableApp, app);
		})();

		expect(runtimeStop).toHaveBeenCalledTimes(1);
		expect(dispose).toHaveBeenCalledTimes(1);
	});

	it('does not dispose the preview server immediately after preview build', async () => {
		const runtimeHost: RuntimeHost = {
			start: vi.fn(),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const buildStatic = vi.fn().mockResolvedValue(undefined);
		const dispose = vi.fn().mockResolvedValue(undefined);
		const app = new EcopagesApp(
			{
				appConfig: disposalAppConfig(),
				cliArgs: { ...defaultCliArgs, preview: true },
			},
			{
				runtimeHost,
				createServerAdapter: async () =>
					({
						...createMockServerAdapter(dispose),
						buildStatic,
					}) as unknown as NodeServerAdapter,
			},
		);

		await app.start();

		expect(buildStatic).toHaveBeenCalledWith({ preview: true, keepGoing: false });
		expect(dispose).not.toHaveBeenCalled();
		expect(runtimeHost.stop).not.toHaveBeenCalled();
	});

	it('can restart after stop and dispose the next server', async () => {
		const firstServer = { id: 'first-node-server' } as unknown as NodeHttpServer;
		const secondServer = { id: 'second-node-server' } as unknown as NodeHttpServer;
		const runtimeStop = vi.fn().mockResolvedValue(undefined);
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValueOnce(firstServer).mockResolvedValueOnce(secondServer),
			stop: runtimeStop,
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const dispose = vi.fn().mockResolvedValue(undefined);
		const createServerAdapter = vi.fn(async () => createMockServerAdapter(dispose));
		const app = createTestApp(runtimeHost, createServerAdapter);

		await app.start();
		await app.stop();
		await app.start();
		await app.stop();

		expect(runtimeStop).toHaveBeenCalledTimes(2);
		expect(runtimeStop).toHaveBeenNthCalledWith(1, firstServer, { drainResponsesForMs: 0 });
		expect(runtimeStop).toHaveBeenNthCalledWith(2, secondServer, { drainResponsesForMs: 0 });
		expect(createServerAdapter).toHaveBeenCalledTimes(2);
		expect(dispose).toHaveBeenCalledTimes(2);
	});

	it('reinitializes the request pipeline when fetch follows stop', async () => {
		const server = { id: 'node-server' } as unknown as NodeHttpServer;
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValue(server),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		let generation = 0;
		const createServerAdapter = vi.fn(async () => {
			generation += 1;
			const adapter = createMockServerAdapter();
			return {
				...adapter,
				handleRequest: async () => new Response(`generation ${generation}`),
			} as unknown as NodeServerAdapter;
		});
		const app = createTestApp(runtimeHost, createServerAdapter);

		await app.start();
		await app.stop();
		const response = await app.fetch(new Request('http://localhost:3000/'));

		expect(await response.text()).toBe('generation 2');
		expect(createServerAdapter).toHaveBeenCalledTimes(2);
	});

	it('shares one startup when start is called concurrently', async () => {
		const server = { id: 'node-server' } as unknown as NodeHttpServer;
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValue(server),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const createServerAdapter = vi.fn(async () => createMockServerAdapter());
		const app = createTestApp(runtimeHost, createServerAdapter);

		await Promise.all([app.start(), app.start()]);

		expect(createServerAdapter).toHaveBeenCalledTimes(1);
		expect(runtimeHost.start).toHaveBeenCalledTimes(1);
	});

	it('stops a server that finishes binding after stop() was called', async () => {
		const server = { id: 'node-server' } as unknown as NodeHttpServer;
		const binding = Promise.withResolvers<NodeHttpServer>();
		const runtimeHost: RuntimeHost = {
			start: vi.fn(() => binding.promise),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const dispose = vi.fn().mockResolvedValue(undefined);
		const completeInitialization = vi.fn().mockResolvedValue(undefined);
		const app = createTestApp(
			runtimeHost,
			async () =>
				({
					...createMockServerAdapter(dispose),
					completeInitialization,
				}) as unknown as NodeServerAdapter,
		);

		const started = app.start();
		await vi.waitFor(() => expect(runtimeHost.start).toHaveBeenCalledOnce());
		const stopped = app.stop();
		binding.resolve(server);

		await expect(started).resolves.toBeUndefined();
		await stopped;
		await app.stop();

		expect(completeInitialization).not.toHaveBeenCalled();
		expect(runtimeHost.stop).toHaveBeenCalledExactlyOnceWith(server, { drainResponsesForMs: 0 });
		expect(dispose).toHaveBeenCalledOnce();
	});

	it('does not restart when stop() is called while the adapter initializes', async () => {
		const initialized = Promise.withResolvers<void>();
		const runtimeHost: RuntimeHost = {
			start: vi.fn(),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const dispose = vi.fn().mockResolvedValue(undefined);
		const createServerAdapter = vi.fn(
			async () =>
				({
					...createMockServerAdapter(dispose),
					initialize: () => initialized.promise,
				}) as unknown as NodeServerAdapter,
		);
		const app = createTestApp(runtimeHost, createServerAdapter);

		const started = app.start();
		await vi.waitFor(() => expect(createServerAdapter).toHaveBeenCalledOnce());
		const stopped = app.stop();
		initialized.resolve();

		await expect(started).resolves.toBeUndefined();
		await stopped;

		expect(createServerAdapter).toHaveBeenCalledOnce();
		expect(runtimeHost.start).not.toHaveBeenCalled();
		expect(dispose).toHaveBeenCalledOnce();
	});

	it('leaves nothing running when stop() follows a start() queued behind a stop', async () => {
		const firstServer = { id: 'first-node-server' } as unknown as NodeHttpServer;
		const secondServer = { id: 'second-node-server' } as unknown as NodeHttpServer;
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValueOnce(firstServer).mockResolvedValueOnce(secondServer),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const createServerAdapter = vi.fn(async () => createMockServerAdapter());
		const app = createTestApp(runtimeHost, createServerAdapter);

		await app.start();
		const firstStop = app.stop();
		const restarted = app.start();
		const secondStop = app.stop();

		await Promise.all([firstStop, secondStop]);
		await expect(restarted).resolves.toBeUndefined();

		expect(runtimeHost.start).toHaveBeenCalledOnce();
		expect(createServerAdapter).toHaveBeenCalledOnce();
		expect(runtimeHost.stop).toHaveBeenCalledExactlyOnceWith(firstServer, { drainResponsesForMs: 0 });
	});

	it('does not run the start callback when stop() is called during the preview build', async () => {
		const built = Promise.withResolvers<string>();
		const runtimeHost: RuntimeHost = {
			start: vi.fn(),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const buildStatic = vi.fn(() => built.promise);
		const dispose = vi.fn().mockResolvedValue(undefined);
		const app = new EcopagesApp(
			{
				appConfig: disposalAppConfig(),
				cliArgs: { ...defaultCliArgs, preview: true },
			},
			{
				runtimeHost,
				createServerAdapter: async () =>
					({
						...createMockServerAdapter(dispose),
						buildStatic,
					}) as unknown as NodeServerAdapter,
			},
		);
		const onAppStart = vi.fn();

		const started = app.start(onAppStart);
		await vi.waitFor(() => expect(buildStatic).toHaveBeenCalledOnce());
		const stopped = app.stop();
		built.resolve('http://localhost:3000');

		await expect(started).resolves.toBeUndefined();
		await stopped;

		expect(onAppStart).not.toHaveBeenCalled();
		expect(dispose).toHaveBeenCalledOnce();
	});

	it('stops a bound server when watch-session startup fails', async () => {
		const server = { id: 'node-server' } as unknown as NodeHttpServer;
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValue(server),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const firstDispose = vi.fn().mockResolvedValue(undefined);
		let generation = 0;
		const createServerAdapter = vi.fn(async () => {
			generation += 1;
			const adapter = createMockServerAdapter(firstDispose);
			return {
				...adapter,
				completeInitialization:
					generation === 1 ? vi.fn().mockRejectedValue(new Error('watcher failed')) : async () => {},
				handleRequest: async () => new Response(`generation ${generation}`),
			} as unknown as NodeServerAdapter;
		});
		const app = createTestApp(runtimeHost, createServerAdapter);

		await expect(app.start()).rejects.toThrow('watcher failed');
		const response = await app.fetch(new Request('http://localhost:3000/'));

		expect(runtimeHost.stop).toHaveBeenCalledWith(server);
		expect(firstDispose).toHaveBeenCalledOnce();
		expect(await response.text()).toBe('generation 2');
	});
});

describe('EcopagesApp onStop', () => {
	/** An app whose stop records its steps in `steps`. */
	function createRecordingApp({
		pageCache,
		dispose = async () => {},
		start = true,
		dev,
	}: {
		pageCache?: { waitForRenders(): Promise<void> };
		dispose?: () => Promise<void>;
		start?: boolean;
		dev?: { restart?: (reason: string) => void; exitForRestart: () => void };
	} = {}) {
		const steps: string[] = [];
		const server = { id: 'node-server' } as unknown as NodeHttpServer;
		const stop = vi.fn<RuntimeHost['stop']>(async () => void steps.push('responses'));
		const devServerGraph = dev && {
			setRestartHandler: (handler: (reason: string) => void) => void (dev.restart = handler),
			restartResponse: () => undefined,
		};
		const app = new EcopagesApp(
			{
				appConfig: {
					appRuntime: { origin: 'http://localhost:3000', hmr: null, pageCache, devServerGraph },
				} as never,
				cliArgs: { ...defaultCliArgs, start, dev: dev !== undefined },
				host: dev && ({ dev: { takeRestartReason: () => undefined, ...dev } } as never),
			},
			{
				runtimeHost: {
					start: vi.fn().mockResolvedValue(server),
					stop,
					getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
				},
				createServerAdapter: async () =>
					createMockServerAdapter(
						vi.fn(async () => {
							steps.push('teardown');
							await dispose();
						}),
					),
			},
		);
		return { app, steps, stop };
	}

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('runs the callbacks one after another, after responses and page rebuilds and before the teardown', async () => {
		const rebuilt = Promise.withResolvers<void>();
		const { app, steps } = createRecordingApp({
			pageCache: {
				waitForRenders: async () => {
					await rebuilt.promise;
					steps.push('rebuild');
				},
			},
		});
		app.onStop(async () => {
			await Promise.resolve();
			steps.push('first');
			app.onStop(() => void steps.push('added late'));
		}).onStop(() => void steps.push('second'));
		await app.start();

		const stopped = app.stop();
		await vi.waitFor(() => expect(steps).toEqual(['responses']));
		rebuilt.resolve();
		await stopped;

		expect(steps).toEqual(['responses', 'rebuild', 'first', 'second', 'added late', 'teardown']);
	});

	it('runs the callbacks once for each stop, not for a second call of the same one', async () => {
		const { app } = createRecordingApp();
		const close = vi.fn();
		app.onStop(close);
		await app.start();

		await Promise.all([app.stop(), app.stop()]);
		await app.stop();
		expect(close).toHaveBeenCalledTimes(1);

		await app.start();
		await app.stop();
		expect(close).toHaveBeenCalledTimes(2);
	});

	it.each([
		['the adapter initializes', { initialize: () => Promise.reject(new Error('setup failed')) }, {}],
		['the port is bound', {}, { start: () => Promise.reject(new Error('setup failed')) }],
		['the Integrations start', { completeInitialization: () => Promise.reject(new Error('setup failed')) }, {}],
	])(
		'gives the signals back when the start fails while %s, and leaves the callbacks to stop()',
		async (_when, failing, failingHost) => {
			const runtimeHost: RuntimeHost = {
				start: vi.fn().mockResolvedValue({} as NodeHttpServer),
				stop: vi.fn().mockResolvedValue(undefined),
				getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
				...failingHost,
			};
			const app = createSignalApp(runtimeHost, Object.assign(createMockServerAdapter(), failing));
			const close = vi.fn();
			app.onStop(close);
			const listeners = process.listenerCount('SIGTERM');

			await expect(app.start()).rejects.toThrow('setup failed');
			expect(process.listenerCount('SIGTERM')).toBe(listeners);
			expect(close).not.toHaveBeenCalled();

			await app.stop();
			await app.stop();
			expect(close).toHaveBeenCalledOnce();
		},
	);

	it('answers the stop signals again after a start that waited for a stop', async () => {
		const runtimeHost: RuntimeHost = {
			start: vi.fn().mockResolvedValue({} as NodeHttpServer),
			stop: vi.fn().mockResolvedValue(undefined),
			getOrigin: vi.fn().mockReturnValue('http://localhost:3000'),
		};
		const app = createSignalApp(runtimeHost, createMockServerAdapter());
		const listeners = process.listenerCount('SIGTERM');

		await app.start();
		expect(process.listenerCount('SIGTERM')).toBe(listeners + 1);
		const stopped = app.stop();
		await app.start();
		await stopped;
		expect(process.listenerCount('SIGTERM')).toBe(listeners + 1);

		await app.stop();
		expect(process.listenerCount('SIGTERM')).toBe(listeners);
	});

	it('runs the callbacks when the stop comes while the app starts', async () => {
		const { app, stop } = createRecordingApp();
		const close = vi.fn();
		app.onStop(close);

		const started = app.start();
		await app.stop();

		await expect(started).resolves.toBeUndefined();
		expect(close).toHaveBeenCalledOnce();
		expect(stop).not.toHaveBeenCalled();
	});

	it('runs the other callbacks and the teardown when one throws, then rejects with its name', async () => {
		const { app, steps } = createRecordingApp();
		const failure = new Error('connection lost');
		app.onStop(function closeDatabase() {
			throw failure;
		}).onStop(() => void steps.push('second'));
		await app.start();

		const error = await app.stop().catch((reason: unknown) => reason);

		expect(error).toMatchObject({ message: 'onStop callback 1 (closeDatabase) failed', cause: failure });
		expect(steps).toEqual(['responses', 'second', 'teardown']);
	});

	it.each([
		['app.stop()', (app: EcopagesApp) => app.stop(), 0],
		['app.stop(false)', (app: EcopagesApp) => app.stop(false), 6_000],
	])(
		'ends %s after 9 seconds and names the callback that still runs',
		async (_name, stopApp, drainResponsesForMs) => {
			const { app, stop } = createRecordingApp();
			app.onStop(async function flushQueue() {
				await app.stop();
			});
			await app.start();
			vi.useFakeTimers();

			const stopped = stopApp(app).then(
				() => 'stopped',
				(error: Error) => error.message,
			);
			await vi.advanceTimersByTimeAsync(8_999);
			expect(await Promise.race([stopped, Promise.resolve('open')])).toBe('open');
			await vi.advanceTimersByTimeAsync(1);

			expect(await stopped).toBe(
				'The app did not stop within 9 seconds: onStop callback 1 (flushQueue) did not end.',
			);
			expect(stop).toHaveBeenCalledWith(expect.anything(), { drainResponsesForMs });
		},
	);

	it('runs the callbacks though a page render does not end within 6 seconds, and warns about it', async () => {
		const warned = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const { app } = createRecordingApp({
			pageCache: { waitForRenders: () => new Promise(() => {}) },
		});
		const close = vi.fn();
		app.onStop(close);
		await app.start();
		vi.useFakeTimers();

		const stopped = app.stop(false);
		await vi.advanceTimersByTimeAsync(5_999);
		expect(close).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		await stopped;

		expect(close).toHaveBeenCalledOnce();
		expect(warned).toHaveBeenCalledExactlyOnceWith('The stop goes on, but a page render did not finish.');
	});

	it('does not warn when no page is being rebuilt, though the open requests used up the 6 seconds', async () => {
		const warned = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const { app, stop } = createRecordingApp({
			pageCache: { waitForRenders: async () => {} },
		});
		stop.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 6_000)));
		await app.start();
		vi.useFakeTimers();

		const stopped = app.stop(false);
		await vi.advanceTimersByTimeAsync(6_001);
		await stopped;

		expect(warned).not.toHaveBeenCalled();
	});

	it('restarts the development server after 3 seconds though a callback hangs, and names it', async () => {
		const logged = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const dev: { restart?: (reason: string) => void; exitForRestart: () => void } = { exitForRestart: vi.fn() };
		const { app, stop } = createRecordingApp({ start: false, dev });
		app.onStop(function flushQueue() {
			return new Promise<void>(() => {});
		});
		await app.start();
		vi.useFakeTimers();

		dev.restart?.('app.ts changed');
		await vi.advanceTimersByTimeAsync(2_999);
		expect(dev.exitForRestart).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);

		expect(dev.exitForRestart).toHaveBeenCalledOnce();
		expect(stop).toHaveBeenCalledWith(expect.anything(), { drainResponsesForMs: 1_000 });
		expect(logged).toHaveBeenCalledWith(expect.stringContaining('onStop callback 1 (flushQueue) did not end'));
	});
});
