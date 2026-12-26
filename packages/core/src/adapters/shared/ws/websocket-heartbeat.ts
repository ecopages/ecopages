/** How often a connection is pinged. It has until the next ping to be heard from. */
export const HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * How many bytes may have been sent to a connection since it last answered a ping for the next ping still to be judged.
 * Behind more, a ping can wait longer than an interval on a slow link.
 */
export const HEARTBEAT_JUDGED_BYTES = 64 * 1024;

/** A connection the heartbeat can check. */
export type HeartbeatClient = {
	ping(data: string): void;
	terminate(): void;
	on(event: 'pong', listener: (data: { toString(): string }) => void): unknown;
	on(event: 'close', listener: () => void): unknown;
};

/** The socket a connection reads from. */
export type HeartbeatSocket = {
	on(event: 'data', listener: () => void): unknown;
};

/** What the heartbeat stops with. */
export type HeartbeatLifetime = {
	once(event: 'close', listener: () => void): unknown;
};

export type WebSocketHeartbeat = {
	/**
	 * Checks `client`, which reads from `socket`, until it closes. Returns what to call with the size of each message
	 * sent to it.
	 */
	watch(client: HeartbeatClient, socket: HeartbeatSocket): (byteLength: number) => void;
};

type Connection = {
	client: HeartbeatClient;
	/** Whether anything arrived since the last round. */
	heard: boolean;
	/** The bytes sent that no answered ping came after. */
	unanswered: number;
	/** The ping that waits for its pong: the data it carries, and what `unanswered` was when it was first sent. */
	pinged: { id: string; behind: number } | undefined;
};

/**
 * Pings the watched connections each {@link HEARTBEAT_INTERVAL_MS}, and terminates one that is silent: its ping is not
 * answered and nothing at all arrived from it since the round before.
 * A ping is repeated each round, with the same data, until a pong carries that data.
 *
 * @remarks
 * Without it a client whose network vanished keeps its socket, and whatever the app holds for it, until something is
 * written to it. It must not end a connection that is only slow, so:
 *
 * - Anything that arrives counts, a part of a frame included, since a pong waits behind what the client is sending.
 * - A ping sent behind more than {@link HEARTBEAT_JUDGED_BYTES} without an answer is never judged, since it may still be
 *   on its way. Node and Bun do not report how far a write has come. A vanished client with that much on the way is
 *   left to TCP, which gives up on unacknowledged data after some minutes, and the repeated pings are such data; one
 *   whose machine still acknowledges but never reads stays, up to the limit on what may wait for it.
 * - A round judges only once the event loop has polled for I/O, so what waited unread while the loop was blocked counts.
 *
 * The interval runs until `lifetime` closes, and does not keep the process alive.
 */
export function startWebSocketHeartbeat(lifetime: HeartbeatLifetime): WebSocketHeartbeat {
	const connections = new Set<Connection>();
	let lastPingId = 0;
	const beat = () => {
		for (const connection of connections) {
			const { client, heard, pinged } = connection;
			connection.heard = false;
			if (pinged && !heard && pinged.behind <= HEARTBEAT_JUDGED_BYTES) {
				client.terminate();
				continue;
			}
			connection.pinged ??= { id: String((lastPingId += 1)), behind: connection.unanswered };
			client.ping(connection.pinged.id);
		}
	};
	const timer = setInterval(() => setImmediate(beat), HEARTBEAT_INTERVAL_MS);
	timer.unref();
	lifetime.once('close', () => clearInterval(timer));

	return {
		watch(client, socket) {
			const connection: Connection = { client, heard: false, unanswered: 0, pinged: undefined };
			connections.add(connection);
			socket.on('data', () => {
				connection.heard = true;
			});
			client.on('pong', (data) => {
				if (data.toString() !== connection.pinged?.id) return;
				connection.unanswered -= connection.pinged.behind;
				connection.pinged = undefined;
			});
			client.on('close', () => connections.delete(connection));
			return (byteLength) => {
				connection.unanswered += byteLength;
			};
		},
	};
}
