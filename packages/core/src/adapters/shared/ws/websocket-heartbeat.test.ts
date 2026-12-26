import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_JUDGED_BYTES, startWebSocketHeartbeat } from './websocket-heartbeat.ts';

/** Lets the round that the interval started judge. */
async function judged(): Promise<void> {
	for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

async function rounds(count: number): Promise<void> {
	for (let round = 0; round < count; round += 1) {
		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
		await judged();
	}
}

function createHeartbeat() {
	const lifetime = new EventEmitter();
	const heartbeat = startWebSocketHeartbeat(lifetime);
	const connect = ({ answers = false } = {}) => {
		const socket = new EventEmitter();
		const client = Object.assign(new EventEmitter(), {
			ping: vi.fn((data: string) => {
				if (answers) client.emit('pong', Buffer.from(data));
			}),
			terminate: vi.fn(),
		});
		const sent = heartbeat.watch(client, socket);
		/** Answers the ping last sent. */
		const pong = () => client.emit('pong', Buffer.from(client.ping.mock.lastCall![0]));
		return { client, socket, sent, pong };
	};
	return { lifetime, connect };
}

describe('startWebSocketHeartbeat', () => {
	beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('pings each connection every interval, and keeps one that answers', async () => {
		const { client } = createHeartbeat().connect({ answers: true });

		await rounds(3);

		expect(client.ping).toHaveBeenCalledTimes(3);
		expect(client.terminate).not.toHaveBeenCalled();
	});

	it('terminates a silent connection on the round after the ping', async () => {
		const { client } = createHeartbeat().connect();

		await rounds(1);
		expect(client.terminate).not.toHaveBeenCalled();
		await rounds(1);

		expect(client.ping).toHaveBeenCalledOnce();
		expect(client.terminate).toHaveBeenCalledOnce();
	});

	it('keeps a connection that bytes arrived from since the last round, and ends it once they stop', async () => {
		const { client, socket } = createHeartbeat().connect();

		await rounds(1);
		for (let round = 0; round < 4; round += 1) {
			socket.emit('data');
			await rounds(1);
		}
		expect(client.terminate).not.toHaveBeenCalled();
		await rounds(1);

		expect(client.terminate).toHaveBeenCalledOnce();
	});

	it('does not judge a ping sent behind more than the judged bytes, and judges again once it is answered', async () => {
		const { client, sent, pong } = createHeartbeat().connect();

		sent(HEARTBEAT_JUDGED_BYTES + 1);
		await rounds(5);
		expect(client.terminate).not.toHaveBeenCalled();
		pong();
		await rounds(2);

		expect(client.terminate).toHaveBeenCalledOnce();
	});

	it('repeats the ping of a connection it does not judge every round, until that ping is answered', async () => {
		const { client, sent, pong } = createHeartbeat().connect();
		const data = () => client.ping.mock.calls.map(([id]) => id);

		sent(HEARTBEAT_JUDGED_BYTES + 1);
		await rounds(3);
		expect(data()).toEqual([data()[0], data()[0], data()[0]]);
		pong();
		await rounds(1);

		expect(data()[3]).not.toBe(data()[0]);
	});

	it('ignores a pong that does not carry the data of the waiting ping', async () => {
		const { client, sent } = createHeartbeat().connect();

		sent(HEARTBEAT_JUDGED_BYTES + 1);
		await rounds(1);
		client.emit('pong', Buffer.alloc(0));
		client.emit('pong', Buffer.from('another'));
		await rounds(2);

		expect(client.terminate).not.toHaveBeenCalled();
	});

	it('judges a ping behind at most the judged bytes, counting only what no answered ping came after', async () => {
		const { client, sent, pong } = createHeartbeat().connect();

		sent(HEARTBEAT_JUDGED_BYTES * 2);
		await rounds(1);
		sent(HEARTBEAT_JUDGED_BYTES);
		pong();
		await rounds(2);

		expect(client.terminate).toHaveBeenCalledOnce();
	});

	it('reads what waits in the socket before it judges, after the event loop was blocked', async () => {
		const { client, socket, pong } = createHeartbeat().connect();
		await rounds(1);

		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
		socket.emit('data');
		pong();
		await judged();

		expect(client.terminate).not.toHaveBeenCalled();
	});

	it('runs one interval for all connections until the lifetime closes, and drops a closed one', async () => {
		const { lifetime, connect } = createHeartbeat();
		const gone = connect({ answers: true });
		const staying = connect({ answers: true });
		gone.client.emit('close');

		await rounds(1);
		expect(vi.getTimerCount()).toBe(1);
		expect(gone.client.ping).not.toHaveBeenCalled();
		expect(staying.client.ping).toHaveBeenCalledOnce();
		lifetime.emit('close');

		expect(vi.getTimerCount()).toBe(0);
	});

	it('does not keep the process alive', () => {
		vi.useRealTimers();
		const interval = vi.spyOn(globalThis, 'setInterval');
		const { lifetime } = createHeartbeat();

		const timer = interval.mock.results[0]!.value as NodeJS.Timeout;
		expect(timer.hasRef()).toBe(false);
		lifetime.emit('close');
	});
});
