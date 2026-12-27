import { lookup } from 'node:dns/promises';
import type { EventEmitter } from 'node:events';
import { createServer, type Server as NodeServerInstance, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { DEFAULT_ECOPAGES_HOSTNAME, DEFAULT_ECOPAGES_PORT } from '../../constants.ts';
import type { TrustProxy } from '../../config/user-config-types.ts';
import { appLogger } from '../../global/app-logger.ts';
import type { HostPolicy } from '../shared/http/host-policy.ts';
import { refuseHost, resolveAllowedOrigin } from './request-host.ts';
import { resolveServeRuntimeOrigin } from '../shared/runtime/runtime-app-bootstrap.ts';
import { ClientDisconnectedError } from '../../errors/client-disconnected-error.ts';
import { isCausedByAbort } from '../../errors/is-caused-by-abort.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';

type NodeServerFactory = typeof createServer;

export type NodeRuntimeServeOptions = {
	port?: number;
	hostname?: string;
	/** Which of `X-Forwarded-Host` and `X-Forwarded-Proto` a request URL may read. */
	trustProxy?: TrustProxy;
	/**
	 * The hosts this server answers. A request for any other host gets HTTP 400 before `handleRequest`.
	 *
	 * @remarks
	 * Required, so no server can start without deciding which hosts it answers. `NodeServerAdapter` builds it from
	 * the config for the app server and for `ecopages preview`; `allowedHosts: true` allows every host.
	 */
	hostPolicy: HostPolicy;
	handleRequest(request: Request): Promise<Response>;
};

/**
 * The transport surface `EcopagesApp` and `NodeServerAdapter` use.
 *
 * @remarks
 * Tests pass a fake with this shape to run the app lifecycle without binding a port.
 */
export type RuntimeHost = Pick<NodeRuntimeHost, 'start' | 'stop' | 'getOrigin'>;

export type NodeRuntimeStopOptions = {
	/** How long open responses may run on before their connections are closed. None by default. */
	drainResponsesForMs?: number;
};

/**
 * Node runtime host that binds the shared Web-request pipeline onto a concrete
 * Node HTTP server.
 *
 * @remarks
 * The host owns only transport concerns: creating the Node listener, converting
 * requests through `NodeHttpRequestBridge`, and handling socket-level failures.
 * Routing and rendering remain in the shared server adapter.
 */
export class NodeRuntimeHost {
	/**
	 * Every open socket per started server, including upgraded WebSocket sockets.
	 *
	 * @remarks
	 * `closeAllConnections()` stops tracking a socket once it is upgraded, yet
	 * `server.close()` still waits for it, so a forced stop destroys these too.
	 */
	private readonly sockets = new WeakMap<NodeServerInstance, OpenItems<Socket>>();
	private readonly activeResponses = new WeakMap<NodeServerInstance, OpenItems<ServerResponse>>();
	private readonly stoppingServers = new WeakSet<NodeServerInstance>();

	/**
	 * Creates a Node runtime host; tests inject the request bridge and server factory.
	 */
	private readonly requestBridge: NodeHttpRequestBridge;
	private readonly serverFactory: NodeServerFactory;

	constructor(requestBridge: NodeHttpRequestBridge, serverFactory: NodeServerFactory = createServer) {
		this.requestBridge = requestBridge;
		this.serverFactory = serverFactory;
	}

	/**
	 * Starts the Node HTTP server and wires each request through the shared Web
	 * request pipeline.
	 *
	 * @remarks
	 * Client disconnects are treated as normal aborts and are not logged. Other
	 * failures here (the response write, or an uninitialised adapter) are logged
	 * with their stack and answered with 500.
	 *
	 * The hostname is resolved to its first address before `listen()`, which is
	 * what Node does internally. Bun instead tries every address the name resolves
	 * to, so when `localhost:<port>` is taken on `::1` it binds `127.0.0.1` and
	 * never reports `EADDRINUSE`, leaving two servers behind one origin.
	 */
	public async start(serveOptions: NodeRuntimeServeOptions): Promise<NodeServerInstance> {
		const hostname = String(serveOptions.hostname ?? DEFAULT_ECOPAGES_HOSTNAME);
		const port = Number(serveOptions.port ?? DEFAULT_ECOPAGES_PORT);
		const { address } = await lookup(hostname);

		const responses: OpenItems<ServerResponse> = new Map();
		let server: NodeServerInstance;
		server = this.serverFactory(async (req, res) => {
			trackUntilClosed(responses, res);
			if (this.stoppingServers.has(server)) res.setHeader('connection', 'close');
			let webRequest: Request | undefined;
			try {
				const runtimeOrigin = this.getOrigin(server, serveOptions);
				const origin = resolveAllowedOrigin(
					req,
					runtimeOrigin,
					serveOptions.trustProxy,
					serveOptions.hostPolicy,
				);
				if (origin === null) {
					refuseHost(res);
					return;
				}
				webRequest = this.requestBridge.createWebRequest(req, res, runtimeOrigin, {
					trustProxy: serveOptions.trustProxy,
					origin,
				});
				const response = await serveOptions.handleRequest(webRequest);
				await this.requestBridge.sendNodeResponse(res, response);
			} catch (error) {
				if (error instanceof ClientDisconnectedError || isCausedByAbort(error, webRequest?.signal)) {
					return;
				}

				appLogger.error('Node server adapter request failed', error);
				res.statusCode = 500;
				res.end('Internal Server Error');
			}
		});

		const sockets: OpenItems<Socket> = new Map();
		this.sockets.set(server, sockets);
		this.activeResponses.set(server, responses);
		server.on('connection', (socket) => trackUntilClosed(sockets, socket));

		await new Promise<void>((resolve, reject) => {
			server.once('error', reject);
			server.listen(port, address, () => {
				server.off('error', reject);
				resolve();
			});
		});

		return server;
	}

	/**
	 * Stops the Node HTTP server: it takes no new connection, lets open responses run on for `drainResponsesForMs`, then
	 * closes the remaining connections, WebSocket connections included.
	 */
	public async stop(
		server: NodeServerInstance,
		{ drainResponsesForMs = 0 }: NodeRuntimeStopOptions = {},
	): Promise<void> {
		this.stoppingServers.add(server);
		const closed = new Promise<void>((resolve, reject) => {
			server.close((error) => {
				if (error) {
					reject(error);
					return;
				}

				resolve();
			});
		});
		await Promise.all([closed, this.closeConnections(server, drainResponsesForMs)]);
	}

	/**
	 * Destroys every open socket, once no response is open or after `drainResponsesForMs`.
	 *
	 * @remarks
	 * It resolves once what it cut off has closed, so each `request.signal` has aborted and each WebSocket `onClose`
	 * hook has been called before a caller goes on. `ws` reports a close some ticks after its socket did, hence the
	 * immediate. A pipelined response that has no socket yet is not waited for: it closes with the connection it waits on.
	 */
	private async closeConnections(server: NodeServerInstance, drainResponsesForMs: number): Promise<void> {
		const responses: OpenItems<ServerResponse> = this.activeResponses.get(server) ?? new Map();
		if (drainResponsesForMs > 0) await this.drainResponses(server, responses, drainResponsesForMs);
		const cutOffResponses = [...responses].flatMap(([response, closed]) => (response.socket ? [closed] : []));
		server.closeAllConnections();
		const sockets = [...(this.sockets.get(server) ?? [])];
		for (const [socket] of sockets) socket.destroy();
		await Promise.all([...cutOffResponses, ...sockets.map(([, closed]) => closed)]);
		if (sockets.length > 0) await new Promise((resolve) => setImmediate(resolve));
	}

	/**
	 * Waits until no response is open, for `ms` at most.
	 *
	 * @remarks
	 * A connection kept alive can bring another request while the server stops. It is answered too, and every response
	 * whose head is not written yet asks the client to close the connection, so no further one follows.
	 */
	private async drainResponses(
		server: NodeServerInstance,
		responses: OpenItems<ServerResponse>,
		ms: number,
	): Promise<void> {
		for (const response of responses.keys()) if (!response.headersSent) response.setHeader('connection', 'close');
		const expired = Promise.withResolvers<'expired'>();
		const timer = setTimeout(() => expired.resolve('expired'), ms);
		while (responses.size > 0) {
			const settled = await Promise.race([Promise.all(responses.values()), expired.promise]);
			if (settled === 'expired') break;
			server.closeIdleConnections();
		}
		clearTimeout(timer);
	}

	/**
	 * Resolves the public runtime origin from the bound Node listener.
	 *
	 * @remarks
	 * The host preserves the configured hostname rather than echoing the raw socket
	 * address because users care about the requested host contract, not the local
	 * bind interface that Node chose internally.
	 */
	public getOrigin(server: NodeServerInstance, fallbackServeOptions: { port?: number; hostname?: string }): string {
		const address = server.address();
		const fallbackHostname = fallbackServeOptions.hostname ?? DEFAULT_ECOPAGES_HOSTNAME;

		if (address && typeof address === 'object') {
			return resolveServeRuntimeOrigin({
				hostname: fallbackHostname,
				port: address.port,
			});
		}

		return resolveServeRuntimeOrigin({
			hostname: fallbackHostname,
			port: fallbackServeOptions.port,
		});
	}
}

/** Open responses or sockets, each with a promise that resolves once it has closed. */
type OpenItems<T extends EventEmitter> = Map<T, Promise<void>>;

function trackUntilClosed<T extends EventEmitter>(open: OpenItems<T>, item: T): void {
	const { promise, resolve } = Promise.withResolvers<void>();
	open.set(item, promise);
	item.once('close', () => {
		open.delete(item);
		resolve();
	});
}
