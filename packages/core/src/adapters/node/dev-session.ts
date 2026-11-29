import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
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
import { entryWatcherOwnsConfig } from '../../dev/development-restart.ts';
import { attachNodeHttpWebSocketUpgrades } from '../shared/ws/node-http-websocket-upgrades.ts';
import {
	collectBrowserGraphEntryFiles,
	type BrowserGraphScan,
} from '../../dev/transform-server/dev-browser-graph-scan.ts';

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

export async function disposeDevWebSocketServer(websocketServer: WebSocketServer): Promise<void> {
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
	private readonly websocketServer = new WebSocketServer({ noServer: true });
	private readonly prewarmAbort = new AbortController();
	private watcher: ProjectWatcher | undefined;
	private prewarm: Promise<void> | undefined;
	private disposePromise: Promise<void> | undefined;

	constructor(private readonly options: DevSessionOptions) {
		this.bridge = new NodeClientBridge(options.appConfig.absolutePaths);
		this.hmrManager = new HmrManager({ appConfig: options.appConfig, bridge: this.bridge });
	}

	public async start(): Promise<void> {
		const { appConfig, runtime, server, websocketHandlers } = this.options;
		runtime.hmr = this.hmrManager;
		this.hmrManager.setEnabled(true);
		const [, browserGraphScan] = await Promise.all([this.hmrManager.ensureRuntimeReady(), this.scanBrowserGraph()]);

		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: runtime.origin,
			trustProxy: appConfig.trustProxy,
			hostPolicy: this.options.hostPolicy,
			websocketHandlers,
			preflight: (request, socket, head) => this.handleHmrUpgrade(request, socket, head),
		});

		attachHmrToIntegrations(appConfig);
		await this.hmrManager.warmupBrowserGraph(browserGraphScan);
		await startDevWarmup({ appConfig });
		this.options.configureResponseHandlers();

		this.watcher = new ProjectWatcher({
			config: appConfig,
			refreshRouterRoutesCallback: this.options.createWatchRefreshCallback(),
			hmrManager: this.hmrManager,
			bridge: this.bridge,
			onRestartRequest: this.options.onDevelopmentRestart,
			entryWatcherOwnsConfig: entryWatcherOwnsConfig(),
		});
		await this.watcher.createWatcherSubscription();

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
	 * Scans the app's browser module graph, which runs while the runtime builds.
	 *
	 * @remarks
	 * The entries are the source files of the Page Filesystem Routes and every `.script.` file under the
	 * app source. The vendor graph builds from the result once the Integrations are attached, and
	 * `requestReadiness` resolves after that build, so a request waits for the complete graph.
	 */
	private async scanBrowserGraph(): Promise<BrowserGraphScan> {
		return await this.hmrManager.scanBrowserGraph(
			collectBrowserGraphEntryFiles({
				srcDir: this.options.appConfig.absolutePaths.srcDir,
				pageFiles: this.options.requestPipeline.listPageSourceFiles(),
			}),
		);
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
			this.bridge.subscribe(ws);
			this.hmrManager.sendPendingBuildErrors(ws);
			ws.on('close', () => this.bridge.unsubscribe(ws));
			ws.on('error', (error) => appLogger.error('[HMR] WebSocket error:', error));
		});
		return true;
	}
}
