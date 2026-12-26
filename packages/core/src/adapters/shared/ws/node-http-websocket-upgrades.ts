import { sitePathnameOf } from '../http/base-path-mount.ts';
import type { Duplex } from 'node:stream';
import type { Server as NodeHttpServer, IncomingMessage } from 'node:http';
import { WebSocketServer, type RawData, type WebSocket as WsWebSocket } from 'npm-ws';
import { DEFAULT_MAX_WEBSOCKET_MESSAGE_SIZE } from '../../../constants.ts';
import { HttpError } from '../../../errors/http-error.ts';
import type { TrustProxy } from '../../../config/user-config-types.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { parseSearchParams } from '../../../router/server/parse-search-params.ts';
import type {
	EcopagesSocket,
	EcopagesWebSocketHandler,
	IncomingWebSocketMessage,
	PageQuery,
} from '../../../types/contracts.ts';
import {
	isUpgradeOriginAllowed,
	refuseUpgrade,
	refuseUpgradeHost,
	refuseUpgradeOrigin,
	resolveAllowedOrigin,
} from '../../node/request-host.ts';
import type { HostPolicy } from '../http/host-policy.ts';
import { requestUrlOnOrigin } from '../../node/http-request-bridge.ts';
import { startWebSocketHeartbeat } from './websocket-heartbeat.ts';
import { compileWebSocketRoutes, findWebSocketRoute, type WebSocketRouteMatch } from './ws-pattern-matcher.ts';
import {
	createEcopagesSocket,
	HELD_MESSAGES_LIMIT,
	HeldWebSocketEvents,
	runWebSocketHook,
	toWebSocketCloseInfo,
} from './websocket-lifecycle.ts';

export type NodeHttpWebSocketUpgradePreflight = (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean;

export type AttachNodeHttpWebSocketUpgradesOptions = {
	runtimeOrigin: string;
	/** Which forwarded headers the upgrade request's URL may read. */
	trustProxy?: TrustProxy;
	/**
	 * The hosts the server answers. An upgrade for another host is refused with HTTP 400 before the preflight.
	 *
	 * @remarks
	 * Required, so no upgrade path can run without one. After the host check, an `Origin` that is not the checked
	 * origin is refused with HTTP 403: a handshake from a page on another site, the HMR socket's included. A
	 * handshake without `Origin` comes from a client that is not a browser and passes.
	 */
	hostPolicy: HostPolicy;
	/** The app's Base Path: `defineWebSocket` routes match the Site Path, and an upgrade outside it is destroyed. */
	basePath: string;
	websocketHandlers: Map<string, EcopagesWebSocketHandler<unknown, Record<string, string>>>;
	preflight?: NodeHttpWebSocketUpgradePreflight;
};

/** The `onMessage`, `onClose` and `onError` hooks that still run, by the server of their connection. */
const runningHooks = new WeakMap<NodeHttpServer, Set<Promise<void>>>();

/**
 * Settles once the hooks of `server` that run now have ended, or is `undefined` when none runs.
 *
 * @remarks
 * A stop closes every connection, so what is left then is the async work of the hooks, such as a write to the database.
 * `onConnect` is not among them: it may run as long as its connection, or never end.
 */
export function waitForWebSocketHooks(server: NodeHttpServer): Promise<unknown> | undefined {
	const running = runningHooks.get(server);
	return running?.size ? Promise.all(running) : undefined;
}

/** What `ws` calls a message over `maxPayload`, and a frame too long for it to count. It closes with 1009 for both. */
const OVER_LIMIT_ERROR_CODES: ReadonlySet<string> = new Set([
	'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH',
	'WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH',
]);

type ConnectionSettings = {
	/** Runs a hook of the app, and keeps it among those a stop waits for. */
	runHook: (...hook: Parameters<typeof runWebSocketHook>) => void;
	/** Takes the size of each message sent, for the heartbeat. */
	sent: (byteLength: number) => void;
	maxMessageSize: number;
	/** Logs a warning a client can cause once, so that reconnecting does not fill the log. */
	warnOnce: (message: string) => void;
};

/**
 * Adapts a `ws` connection to the Ecopages socket.
 *
 * @remarks
 * A string goes to `ws` as its UTF-8 bytes, still framed as text: `ws` counts a waiting string by its UTF-16 units in
 * `bufferedAmount`, so the outgoing limit would admit up to three times its bytes.
 */
function adaptNodeWebSocket<TContext, TParams extends Record<string, string>>(
	ws: WsWebSocket,
	kind: string,
	params: TParams,
	search: PageQuery,
	context: TContext,
	closed: AbortSignal,
	stopReceiving: () => void,
	{ sent, warnOnce }: ConnectionSettings,
): EcopagesSocket<TContext, TParams> {
	return createEcopagesSocket(
		{
			send: (data) => {
				const bytes = typeof data === 'string' ? Buffer.from(data) : data;
				ws.send(bytes, { binary: typeof data !== 'string' });
				sent(bytes.byteLength);
			},
			close: (code, reason) => ws.close(code, reason),
			terminate: () => ws.terminate(),
			stopReceiving,
			warnOnce,
			get isOpen() {
				return ws.readyState === ws.OPEN;
			},
			get bufferedAmount() {
				return ws.bufferedAmount;
			},
			closed,
		},
		{ kind, params, search, context },
	);
}

function toUpgradeRequest(upgradeUrl: URL, req: IncomingMessage): Request {
	return new Request(upgradeUrl, {
		method: req.method,
		headers: req.headers as HeadersInit,
	});
}

async function resolveNodeContext<TContext, TParams extends Record<string, string>>(
	request: Request,
	handler: EcopagesWebSocketHandler<TContext, TParams>,
	kind: string,
	params: TParams,
	search: PageQuery,
): Promise<TContext> {
	if (!handler.context) {
		return undefined as unknown as TContext;
	}

	try {
		return (await handler.context({ request, kind, params, search })) as TContext;
	} catch (error) {
		if (error instanceof HttpError && error.status < 500) {
			appLogger.debug(`[WS:${kind}] context() refused the upgrade with ${error.status}: ${error.message}`);
		} else {
			appLogger.error(`[WS:${kind}] context() failed; refusing upgrade.`, error as Error);
		}
		throw error;
	}
}

/**
 * Whether the request has the headers of a WebSocket handshake that `ws` accepts.
 *
 * @remarks
 * `ws` checks them too, but only after `context()`.
 */
function isWebSocketHandshake({ headers }: IncomingMessage): boolean {
	const version = headers['sec-websocket-version'];
	return (
		headers.upgrade?.toLowerCase() === 'websocket' &&
		/^[+/0-9A-Za-z]{22}==$/.test(headers['sec-websocket-key'] ?? '') &&
		(version === '13' || version === '8')
	);
}

/**
 * Reads the socket while `context()` runs, and returns a function that stops and gives what arrived.
 *
 * @remarks
 * Only a socket that is read reports that the client left. It is destroyed then, since `context()` may never settle,
 * and also when the client sends more than {@link HELD_MESSAGES_LIMIT} allows before its handshake is answered.
 */
function readDuringHandshake(socket: Duplex, head: Buffer): () => Buffer {
	const chunks = [head];
	let bytes = head.length;
	const onData = (chunk: Buffer) => {
		chunks.push(chunk);
		bytes += chunk.length;
		if (bytes > HELD_MESSAGES_LIMIT.bytes) socket.destroy();
	};
	const onEnd = () => socket.destroy();
	socket.on('data', onData);
	socket.once('end', onEnd);
	return () => {
		socket.off('data', onData);
		socket.off('end', onEnd);
		return Buffer.concat(chunks);
	};
}

function toRefusalStatus(error: unknown): number {
	return error instanceof HttpError && error.status >= 400 && error.status < 600 ? error.status : 403;
}

function toIncomingMessage(data: RawData, isBinary: boolean): IncomingWebSocketMessage {
	if (!isBinary) return { kind: 'text', text: data.toString() };
	if (Array.isArray(data)) return { kind: 'binary', data: new Uint8Array(Buffer.concat(data)) };
	return { kind: 'binary', data: new Uint8Array(data) };
}

/**
 * Runs the hooks of one open connection.
 *
 * @remarks
 * Once the server has ended the connection, or the app has called `close()`, no message reaches `onMessage`, although
 * the client may send on until it answers the close.
 *
 * The listeners are attached before `onConnect` runs, and what arrives while it is pending waits for it: messages up to
 * a limit, past which the connection is closed with 1008. So the hooks of a connection always start in the order
 * `onConnect`, messages, `onClose`, and `onClose` runs exactly once for every connection whose `onConnect` succeeded,
 * also when the client left meanwhile. The held messages are dropped once the connection is over, since `onConnect` may
 * never finish. After a failed `onConnect` no other hook runs. Without an `onMessage` hook messages are not held or
 * counted: such a connection may send heartbeats for as long as its `onConnect` runs.
 *
 * A text message that cannot become a string is treated as one over the limit, since the conversion throws where no
 * hook guard is, which would stop the process. A route's limit is at most `MAX_WEBSOCKET_MESSAGE_SIZE`, so this
 * is not expected to happen.
 *
 * When a message over the limit ends the connection, `onClose` is told 1009. `ws` reports 1006 then, since it stops
 * reading and so never gets the client's answer to its close frame.
 */
async function setupNodeWebSocketConnection(
	ws: WsWebSocket,
	wsMatch: WebSocketRouteMatch,
	search: PageQuery,
	context: unknown,
	settings: ConnectionSettings,
): Promise<void> {
	const { maxMessageSize, runHook, warnOnce } = settings;
	const { kind, params } = wsMatch;
	const handler = wsMatch.handler as EcopagesWebSocketHandler<unknown, Record<string, string>>;
	const closed = new AbortController();
	const events = new HeldWebSocketEvents(maxMessageSize);
	let endedByMessageLimit = false;
	const socket = adaptNodeWebSocket(
		ws,
		kind,
		params,
		search,
		context,
		closed.signal,
		() => events.refuseMessages(),
		settings,
	);

	/** Logs and reports an error of the connection; `isOverLimit` when it is what ends it for a message too large. */
	const fail = (error: Error, isOverLimit: boolean) => {
		appLogger.debug(`[WS:${kind}] connection error: ${error.message}`);
		if (isOverLimit && !events.isRefusing) {
			events.refuseMessages();
			endedByMessageLimit = true;
			warnOnce(
				`[WS:${kind}] closed a connection that sent a message over ${maxMessageSize} bytes, or a text too long for a string. Set maxMessageSize on the route to change the limit. Logged once per route.`,
			);
		}
		events.event(() => runHook(kind, 'onError', () => handler.onError?.(socket, error)));
	};

	ws.on('message', (data, isBinary) => {
		if (!handler.onMessage || events.isRefusing) return;
		let message: IncomingWebSocketMessage;
		try {
			message = toIncomingMessage(data, isBinary);
		} catch (error) {
			ws.close(1009);
			fail(error as Error, true);
			return;
		}
		const byteLength = message.kind === 'text' ? Buffer.byteLength(message.text) : message.data.byteLength;
		const taken = events.message(byteLength, () => {
			runHook(kind, 'onMessage', () => handler.onMessage?.(socket, message));
		});
		if (taken) return;
		warnOnce(
			`[WS:${kind}] closed a connection that sent too much before onConnect finished: more than ${HELD_MESSAGES_LIMIT.count} messages or ${events.byteLimit} bytes. Logged once per route.`,
		);
		ws.close(1008, 'Too much data before the connection was ready');
	});

	ws.on('close', (code, reason) => {
		closed.abort();
		events.dropMessages();
		const event = toWebSocketCloseInfo(endedByMessageLimit ? 1009 : code, reason.toString());
		events.event(() => runHook(kind, 'onClose', () => handler.onClose?.(socket, event)));
	});

	ws.on('error', (error) => {
		const { code } = error as NodeJS.ErrnoException;
		fail(error, code !== undefined && OVER_LIMIT_ERROR_CODES.has(code));
	});

	try {
		await handler.onConnect?.(socket);
	} catch (error) {
		appLogger.error(`[WS:${kind}] onConnect failed:`, error as Error);
		events.refuseMessages();
		ws.close(1011, 'onConnect failed');
		return;
	}

	events.release();
}

/**
 * Wires Ecopages WebSocket upgrades onto a Node HTTP server's `upgrade` event.
 *
 * Used by the Node adapter. Unmatched upgrades are destroyed.
 *
 * @remarks
 * This is the single owner of the unmatched-upgrade policy: an upgrade claimed
 * by `preflight` (for example `/_hmr`) or a user route is handled here, and
 * anything else is destroyed.
 *
 * `npm-ws` is the `ws` package under an npm alias. Bun replaces every import of `ws` with a module of its own, which
 * completes an upgrade only in the turn of the event loop that received it, so no `context()` could wait for I/O, and
 * which does not send the rest to a client that was slow for a while. The alias gives both runtimes the package.
 * On a connection that already answered a request, some Bun versions hand over the socket still corked, so nothing
 * written to it would leave; it is uncorked first. Node's never is.
 *
 * An upgraded socket always has an `error` listener: Node adds none, and `ws` adds its own only once the handshake is
 * answered. The one added here stays for the life of the socket.
 */
export function attachNodeHttpWebSocketUpgrades(
	server: NodeHttpServer,
	options: AttachNodeHttpWebSocketUpgradesOptions,
): void {
	if (options.websocketHandlers.size === 0 && !options.preflight) {
		return;
	}

	if (runningHooks.has(server)) {
		appLogger.warn('[WS] WebSocket upgrades already attached to this HTTP server; skipping duplicate attach.');
		return;
	}

	const running = new Set<Promise<void>>();
	runningHooks.set(server, running);
	const runHook: ConnectionSettings['runHook'] = (...hook) => {
		const run = runWebSocketHook(...hook);
		running.add(run);
		void run.then(() => running.delete(run));
	};

	const warned = new Set<string>();
	const warnOnce = (message: string): void => {
		if (warned.has(message)) return;
		warned.add(message);
		appLogger.warn(message);
	};

	const serversByLimit = new Map<number, WebSocketServer>();
	/** `ws` takes `maxPayload` per server, so each distinct limit has one. */
	const serverFor = (maxPayload: number): WebSocketServer => {
		let webSocketServer = serversByLimit.get(maxPayload);
		if (!webSocketServer) {
			webSocketServer = new WebSocketServer({ noServer: true, maxPayload });
			serversByLimit.set(maxPayload, webSocketServer);
		}
		return webSocketServer;
	};
	const websocketRoutes = compileWebSocketRoutes(options.websocketHandlers);
	const heartbeat = startWebSocketHeartbeat(server);

	const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
		const origin = resolveAllowedOrigin(req, options.runtimeOrigin, options.trustProxy, options.hostPolicy);
		if (origin === null) {
			refuseUpgradeHost(socket);
			return;
		}
		if (!isUpgradeOriginAllowed(req, origin)) {
			refuseUpgradeOrigin(socket);
			return;
		}

		if (options.preflight?.(req, socket, head)) {
			return;
		}

		const url = requestUrlOnOrigin(req.url, origin);
		const sitePathname = sitePathnameOf(url, options.basePath);
		if (sitePathname === undefined) {
			socket.destroy();
			return;
		}
		let wsMatch: WebSocketRouteMatch | null;
		try {
			wsMatch = findWebSocketRoute(websocketRoutes, sitePathname);
		} catch (error) {
			if (!(error instanceof HttpError) || error.status !== 400) {
				throw error;
			}

			refuseUpgrade(socket, 400);
			return;
		}

		if (!wsMatch) {
			socket.destroy();
			return;
		}
		if (req.method !== 'GET') {
			refuseUpgrade(socket, 405, 'Allow: GET\r\n');
			return;
		}
		if (!isWebSocketHandshake(req)) {
			refuseUpgrade(socket, 400, 'Sec-WebSocket-Version: 13, 8\r\n');
			return;
		}

		const match = wsMatch;
		const search = parseSearchParams(url.searchParams);
		const handler = match.handler as EcopagesWebSocketHandler<unknown, Record<string, string>>;

		const maxMessageSize = handler.maxMessageSize ?? DEFAULT_MAX_WEBSOCKET_MESSAGE_SIZE;
		const webSocketServer = serverFor(maxMessageSize);
		const stopReading = readDuringHandshake(socket, head);

		void resolveNodeContext(toUpgradeRequest(url, req), handler, match.kind, match.params, search)
			.then(
				(context) => {
					const received = stopReading();
					webSocketServer.handleUpgrade(req, socket, received, (ws) => {
						const sent = heartbeat.watch(ws, socket);
						void setupNodeWebSocketConnection(ws, match, search, context, {
							sent,
							maxMessageSize,
							runHook,
							warnOnce,
						});
					});
				},
				(error) => refuseUpgrade(socket, toRefusalStatus(error)),
			)
			.catch((error) => {
				appLogger.error(`[WS:${match.kind}] upgrade failed:`, error as Error);
				socket.destroy();
			});
	};

	server.on('upgrade', (req, socket, head) => {
		const corks = socket.writableCorked;
		for (let cork = 0; cork < corks; cork += 1) socket.uncork();
		socket.on('error', (error) => appLogger.debug(`[WS] upgrade socket: ${error.message}`));
		try {
			handleUpgrade(req, socket, head);
		} catch (error) {
			appLogger.error('[WS] upgrade failed:', error as Error);
			refuseUpgrade(socket, 500);
		}
	});
}
