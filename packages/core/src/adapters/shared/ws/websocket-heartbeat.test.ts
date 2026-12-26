import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEARTBEAT_INTERVAL_MS, startWebSocketHeartbeat } from './websocket-heartbeat.ts';

function createClient({ answers }: { answers: boolean }) {
	const client = Object.assign(new EventEmitter(), {
		ping: vi.fn(() => {
			if (answers) client.emit('pong');
		}),
		terminate: vi.fn(),
	});
	return client;
}

describe('startWebSocketHeartbeat', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('pings each connection every interval, and keeps one that answers', () => {
		const client = createClient({ answers: true });
		startWebSocketHeartbeat({ clients: new Set([client]) }, new EventEmitter());

		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);

		expect(client.ping).toHaveBeenCalledTimes(3);
		expect(client.terminate).not.toHaveBeenCalled();
		expect(client.listenerCount('pong')).toBe(0);
	});

	it('terminates a connection that has not answered by the next ping', () => {
		const client = createClient({ answers: false });
		startWebSocketHeartbeat({ clients: new Set([client]) }, new EventEmitter());

		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
		expect(client.terminate).not.toHaveBeenCalled();
		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);

		expect(client.ping).toHaveBeenCalledOnce();
		expect(client.terminate).toHaveBeenCalledOnce();
	});

	it('runs one interval for all connections, those that come later included, until the lifetime closes', () => {
		const clients = new Set([createClient({ answers: true })]);
		const lifetime = new EventEmitter();
		startWebSocketHeartbeat({ clients }, lifetime);
		const later = createClient({ answers: true });
		clients.add(later);

		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
		expect(vi.getTimerCount()).toBe(1);
		expect(later.ping).toHaveBeenCalledOnce();
		lifetime.emit('close');

		expect(vi.getTimerCount()).toBe(0);
	});

	it('does not keep the process alive', () => {
		vi.useRealTimers();
		const interval = vi.spyOn(globalThis, 'setInterval');
		const lifetime = new EventEmitter();

		startWebSocketHeartbeat({ clients: new Set() }, lifetime);

		const timer = interval.mock.results[0]!.value as NodeJS.Timeout;
		expect(timer.hasRef()).toBe(false);
		lifetime.emit('close');
	});
});
