import { sitePathnameOf } from '../http/base-path-mount.ts';
import type { Duplex } from 'node:stream';
import { STATUS_CODES, type Server as NodeHttpServer, type IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket as WsWebSocket } from 'ws';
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
	refuseUpgradeHost,
	refuseUpgradeOrigin,
	resolveAllowedOrigin,
} from '../../node/request-host.ts';
import type { HostPolicy } from '../http/host-policy.ts';
import { requestUrlOnOrigin } from '../../node/http-request-bridge.ts';
import { compileWebSocketRoutes, findWebSocketRoute, type WebSocketRouteMatch } from './ws-pattern-matcher.ts';
import { createEcopagesSocket, invokeWebSocketHandlerHook, toWebSocketCloseInfo } from './websocket-lifecycle.ts';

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

const attachedUpgradeServers = new WeakSet<NodeHttpServer>();

function adaptNodeWebSocket<TContext, TParams extends Record<string, string>>(
	ws: WsWebSocket,
	kind: string,
	params: TParams,
	search: PageQuery,
	context: TContext,
): EcopagesSocket<TContext, TParams> {
	return createEcopagesSocket(
		{
			send: (data) => ws.send(data),
			close: (code, reason) => ws.close(code, reason),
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
		appLogger.error(`[WS:${kind}] context() failed; refusing upgrade.`, error as Error);
		throw error;
	}
}

function refuseUpgrade(socket: Duplex, error: unknown): void {
	const status = error instanceof HttpError && error.status >= 400 && error.status < 600 ? error.status : 403;
	socket.end(
		`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? 'Error'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
	);
}

async function setupNodeWebSocketConnection(
	ws: WsWebSocket,
	wsMatch: WebSocketRouteMatch,
	search: PageQuery,
	context: unknown,
): Promise<void> {
	const handler = wsMatch.handler as EcopagesWebSocketHandler<unknown, Record<string, string>>;

	const socket = adaptNodeWebSocket(ws, wsMatch.kind, wsMatch.params, search, context);

	try {
		await handler.onConnect?.(socket);
	} catch (error) {
		appLogger.error(`[WS:${wsMatch.kind}] onConnect failed:`, error as Error);
		ws.close(1011, 'onConnect failed');
		return;
	}

	ws.on('message', (msg, isBinary) => {
		const message: IncomingWebSocketMessage = isBinary
			? {
					kind: 'binary',
					data:
						msg instanceof ArrayBuffer
							? new Uint8Array(msg)
							: Array.isArray(msg)
								? new Uint8Array(Buffer.concat(msg))
								: new Uint8Array(msg as Buffer),
				}
			: { kind: 'text', text: msg.toString() };
		invokeWebSocketHandlerHook(wsMatch.kind, 'onMessage', handler.onMessage?.(socket, message));
	});

	ws.on('close', (code, reason) => {
		const event = toWebSocketCloseInfo(code, reason.toString());
		invokeWebSocketHandlerHook(wsMatch.kind, 'onClose', handler.onClose?.(socket, event));
	});

	ws.on('error', (err) => {
		appLogger.error(`[WS:${wsMatch.kind}] error:`, err);
		invokeWebSocketHandlerHook(wsMatch.kind, 'onError', handler.onError?.(socket, err));
	});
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
 */
export function attachNodeHttpWebSocketUpgrades(
	server: NodeHttpServer,
	options: AttachNodeHttpWebSocketUpgradesOptions,
): void {
	if (options.websocketHandlers.size === 0 && !options.preflight) {
		return;
	}

	if (attachedUpgradeServers.has(server)) {
		appLogger.warn('[WS] WebSocket upgrades already attached to this HTTP server; skipping duplicate attach.');
		return;
	}

	attachedUpgradeServers.add(server);

	const userWss = new WebSocketServer({ noServer: true });
	const websocketRoutes = compileWebSocketRoutes(options.websocketHandlers);

	server.on('upgrade', (req, socket, head) => {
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

			socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
			return;
		}

		if (!wsMatch) {
			socket.destroy();
			return;
		}

		const search = parseSearchParams(url.searchParams);
		const handler = wsMatch.handler as EcopagesWebSocketHandler<unknown, Record<string, string>>;
		const baseRequest = toUpgradeRequest(url, req);

		void resolveNodeContext(baseRequest, handler, wsMatch.kind, wsMatch.params, search).then(
			(context) => {
				if (socket.destroyed) {
					return;
				}

				userWss.handleUpgrade(req, socket, head, (ws) => {
					void setupNodeWebSocketConnection(ws, wsMatch, search, context).catch((error) => {
						appLogger.error(`[WS:${wsMatch.kind}] unexpected error:`, error as Error);
						ws.close(1011, 'internal error');
					});
				});
			},
			(error) => {
				if (!socket.destroyed) {
					refuseUpgrade(socket, error);
				}
			},
		);
	});
}
