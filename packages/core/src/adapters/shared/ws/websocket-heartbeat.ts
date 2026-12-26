/** How often a connection is pinged. It has until the next ping to answer. */
export const HEARTBEAT_INTERVAL_MS = 30_000;

/** A connection the heartbeat can check. */
export type HeartbeatClient = {
	ping(): void;
	terminate(): void;
	once(event: 'pong', listener: () => void): unknown;
};

/** A server whose connections the heartbeat checks. */
export type HeartbeatServer = {
	/** Read on each beat. */
	readonly clients: Iterable<HeartbeatClient>;
};

/** What the heartbeat stops with. */
export type HeartbeatLifetime = {
	once(event: 'close', listener: () => void): unknown;
};

/**
 * Pings every connection of `server` each {@link HEARTBEAT_INTERVAL_MS}, and terminates one that has not answered the
 * ping before.
 *
 * @remarks
 * Without it a client whose network vanished keeps its socket, and whatever the app holds for it, until something is
 * written to it. The interval runs until `lifetime` closes, and does not keep the process alive.
 */
export function startWebSocketHeartbeat(server: HeartbeatServer, lifetime: HeartbeatLifetime): void {
	const unanswered = new WeakSet<HeartbeatClient>();
	const timer = setInterval(() => {
		for (const client of server.clients) {
			if (unanswered.has(client)) {
				client.terminate();
				continue;
			}
			unanswered.add(client);
			client.once('pong', () => unanswered.delete(client));
			client.ping();
		}
	}, HEARTBEAT_INTERVAL_MS);
	timer.unref();
	lifetime.once('close', () => clearInterval(timer));
}
