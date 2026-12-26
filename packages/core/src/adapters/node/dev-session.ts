import type { IncomingMessage } from 'node:http';
import { BROWSER_BUILD_PARAM } from '../../router/client/browser-build.ts';
import { DEV_CHANGE_PARAM } from '../../hmr/dev-recovery-events.ts';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'npm-ws';
import { appLogger } from '../../global/app-logger.ts';
import type { AppRuntime } from '../../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { EcopagesWebSocketHandler, ErrorHandler } from '../../types/contracts.ts';
import {
	attachHmrToIntegrations,
	disposeDevResources,
	startDevWarmup,
} from '../shared/runtime/runtime-server-lifecycle.ts';
import { startDevStaticRoutePrewarm } from '../shared/runtime/dev-static-route-prewarm.ts';
import type { ServerRequestPipeline } from '../shared/runtime/server-request-pipeline.ts';
import type { NodeServerInstance } from './server-adapter.ts';
import type { HostPolicy } from '../shared/http/host-policy.ts';
import { requestUrlOnOrigin } from './http-request-bridge.ts';
import { NodeClientBridge } from './node-client-bridge.ts';
import { HmrManager } from '../shared/hmr/hmr-manager.ts';
import { ProjectWatcher } from '../../watchers/project-watcher.ts';
import { attachNodeHttpWebSocketUpgrades } from '../shared/ws/node-http-websocket-upgrades.ts';
import { startWebSocketHeartbeat, type WebSocketHeartbeat } from '../shared/ws/websocket-heartbeat.ts';
import { collectBrowserGraphEntryFiles } from '../../dev/transform-server/dev-browser-module-graph.ts';
import { requireBuildRuntime } from '../../utils/app-runtime.ts';

export type DevSessionOptions = {
	appConfig: EcoPagesAppConfig;
	runtime: AppRuntime;
	server: NodeServerInstance;
	/** The hosts the dev server answers, applied to WebSocket upgrades, the HMR socket included. */
	hostPolicy: HostPolicy;
	requestPipeline: ServerRequestPipeline;
	/** The `app.onError` handler a prewarmed endpoint's errors resolve with. */
	errorHandler?: ErrorHandler;
	websocketHandlers: Map<string, EcopagesWebSocketHandler<unknown, Record<string, string>>>;
	onDevelopmentRestart?: (changedFile: string) => Promise<void>;
	configureResponseHandlers: () => void;
	createWatchRefreshCallback: () => () => Promise<void>;
};

/** The largest message the hot-update socket takes; the server reads none of them. */
const HMR_MAX_MESSAGE_BYTES = 64 * 1024;

/** What {@link disposeDevWebSocketServer} needs of a WebSocket server. */
export type DisposableWebSocketServer = {
	readonly clients: Iterable<{ terminate(): void }>;
	close(callback: (error?: Error) => void): void;
};

export async function disposeDevWebSocketServer(websocketServer: DisposableWebSocketServer): Promise<void> {
	for (const client of websocketServer.clients) {
		client.terminate();
	}

	await new Promise<void>((resolve, reject) => {
		websocketServer.close((error) => {
			if (error) {
				reject(error);
				return;
			}

			resolve();
		});
	});
}

/**
 * Owns the resources that exist only for a watch-mode server session.
 */
export class DevSession {
	private readonly bridge: NodeClientBridge;
	private readonly hmrManager: HmrManager;
	private readonly websocketServer = new WebSocketServer({ noServer: true, maxPayload: HMR_MAX_MESSAGE_BYTES });
	private readonly heartbeat: WebSocketHeartbeat;
	private readonly prewarmAbort = new AbortController();
	private watcher: ProjectWatcher | undefined;
	private prewarm: Promise<void> | undefined;
	private disposePromise: Promise<void> | undefined;

	private readonly options: DevSessionOptions;

	constructor(options: DevSessionOptions) {
		this.options = options;
		const { srcDir, distDir } = options.appConfig.absolutePaths;
		this.bridge = new NodeClientBridge({ srcDir, distDir, basePath: options.appConfig.basePath });
		this.hmrManager = new HmrManager({ appConfig: options.appConfig, bridge: this.bridge });
		this.heartbeat = startWebSocketHeartbeat(this.websocketServer);
	}

	public async start(): Promise<void> {
		const { appConfig, runtime, server, websocketHandlers } = this.options;
		requireBuildRuntime(appConfig).hmr = this.hmrManager;
		this.hmrManager.setEnabled(true);

		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: runtime.origin,
			trustProxy: appConfig.trustProxy,
			hostPolicy: this.options.hostPolicy,
			basePath: appConfig.basePath,
			websocketHandlers,
			maxMessageSize: appConfig.maxWebSocketMessageSize,
			preflight: (request, socket, head) => this.handleHmrUpgrade(request, socket, head),
		});

		attachHmrToIntegrations(appConfig);

		this.watcher = new ProjectWatcher({
			config: appConfig,
			refreshRouterRoutesCallback: this.options.createWatchRefreshCallback(),
			hmrManager: this.hmrManager,
			bridge: this.hmrManager.clientBridge,
			onRestartRequest: this.options.onDevelopmentRestart,
			changesSince: performance.timeOrigin,
		});
		await startDevWarmup({ appConfig });
		await this.warmupBrowserGraphWhileWatching(this.watcher);
		await this.hmrManager.ensureRuntimeReady();
		this.options.configureResponseHandlers();

		this.prewarm = startDevStaticRoutePrewarm({
			pathnames: [...new Set(appConfig.devPrewarmPaths)],
			signal: this.prewarmAbort.signal,
			renderPath: (pathname) =>
				this.options.requestPipeline.renderDevPrewarmPath(pathname, runtime.origin, {
					errorHandler: this.options.errorHandler,
					serverInstance: this.options.server,
				}),
		});
	}

	public dispose(): Promise<void> {
		this.disposePromise ??= this.disposeResources();
		return this.disposePromise;
	}

	/**
	 * Crawls the closure of every Browser Script and builds the vendor graph before the first response, while the
	 * filesystem subscription becomes ready.
	 *
	 * @remarks
	 * The entries are every `.script.` file under the app source; no Page module loads before the first response, so
	 * the startup cost does not grow with the number of Pages. A Page module and its islands are crawled when a render
	 * registers them. `requestReadiness` resolves after this, so a request waits for the graph. It runs after every
	 * Integration's `setup()`, because the crawl compiles each module as the server does, with plugins an Integration
	 * only provides once it is set up, such as React's MDX loader.
	 *
	 * The subscription starts with the crawl so an edit made during it is seen: the edit drops the module's reading,
	 * and the next crawl that reaches it reads it again. The watcher also reports every file its initial index finds
	 * modified since this process started (`changesSince`), so an edit saved before the index reached the file is not
	 * lost. Both settle before either error is thrown, so a failure leaves no rejection unhandled.
	 */
	private async warmupBrowserGraphWhileWatching(watcher: ProjectWatcher): Promise<void> {
		const settled = await Promise.allSettled([
			this.hmrManager.warmupBrowserGraph(
				collectBrowserGraphEntryFiles({ srcDir: this.options.appConfig.absolutePaths.srcDir }),
			),
			watcher.createWatcherSubscription(),
		]);
		const failures = settled.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
		if (failures.length === 1) throw failures[0];
		if (failures.length > 1) throw new AggregateError(failures, 'Failed to start the development session');
	}

	private async disposeResources(): Promise<void> {
		this.prewarmAbort.abort();
		const errors: unknown[] = [];
		try {
			await this.prewarm;
		} catch (error) {
			errors.push(error);
		}
		try {
			await disposeDevWebSocketServer(this.websocketServer);
		} catch (error) {
			errors.push(error);
		}
		try {
			await disposeDevResources({
				projectWatcher: this.watcher,
				appConfig: this.options.appConfig,
				hmrManager: this.hmrManager,
				bridge: this.bridge,
			});
		} catch (error) {
			errors.push(error);
		}
		if (errors.length === 1) throw errors[0];
		if (errors.length > 1) throw new AggregateError(errors, 'Failed to dispose the development session');
	}

	private handleHmrUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
		const { runtime } = this.options;
		const url = requestUrlOnOrigin(request.url, runtime.origin);
		if (url.pathname !== '/_hmr') return false;

		this.websocketServer.handleUpgrade(request, socket, head, (ws) => {
			this.heartbeat.watch(ws, socket);
			this.bridge.subscribe(ws);
			const change = url.searchParams.get(DEV_CHANGE_PARAM);
			this.hmrManager.greetClient(ws, {
				build: url.searchParams.get(BROWSER_BUILD_PARAM),
				change: change === null ? null : Number(change),
			});
			ws.on('close', () => this.bridge.unsubscribe(ws));
			ws.on('error', (error) => appLogger.debug(`[HMR] WebSocket error: ${error.message}`));
		});
		return true;
	}
}
