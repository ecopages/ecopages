import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createEcopagesSocket, STREAM_BUFFER_LIMIT_BYTES } from './websocket-lifecycle.ts';

function createSocket() {
	const connection = new AbortController();
	const transport = { sent: 0, bufferedAmount: 0, closed: connection.signal, close: vi.fn(), send: vi.fn() };
	transport.send.mockImplementation((data: string | Uint8Array) => {
		transport.sent += 1;
		transport.bufferedAmount += data.length;
	});
	const socket = createEcopagesSocket(transport, { kind: '/ws', params: {}, search: {}, context: undefined });
	return { socket, transport, disconnect: () => connection.abort() };
}

describe('sendStream', () => {
	it('stops reading while the connection has too much to write, and goes on once it drained', async () => {
		const { socket, transport } = createSocket();
		let pulled = 0;
		const stream = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					pulled += 1;
					if (pulled > 3) controller.close();
					else controller.enqueue(new Uint8Array(STREAM_BUFFER_LIMIT_BYTES + 1));
				},
			},
			{ highWaterMark: 0 },
		);

		const sent = socket.sendStream(stream);
		await vi.waitFor(() => expect(transport.sent).toBe(1));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(pulled).toBe(1);

		const drain = setInterval(() => (transport.bufferedAmount = 0), 5);
		await sent;
		clearInterval(drain);

		expect(transport.sent).toBe(3);
	});

	it('looks less and less often at a client that stays stalled', async () => {
		vi.useFakeTimers();
		onTestFinished(() => void vi.useRealTimers());
		const { socket, transport, disconnect } = createSocket();
		const looks = vi.fn(() => STREAM_BUFFER_LIMIT_BYTES + 1);
		Object.defineProperty(transport, 'bufferedAmount', { get: looks, set: () => {} });
		const stream = new ReadableStream<Uint8Array>({ pull: (controller) => controller.enqueue(new Uint8Array(1)) });

		const sent = socket.sendStream(stream);
		await vi.advanceTimersByTimeAsync(1000);
		expect(looks.mock.calls.length).toBeLessThan(12);
		looks.mockClear();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(looks.mock.calls.length).toBeLessThanOrEqual(21);

		disconnect();
		await vi.advanceTimersByTimeAsync(1000);
		await sent;
	});

	it.each([
		['the client reads too slowly', STREAM_BUFFER_LIMIT_BYTES + 1],
		['the stream has nothing yet', 0],
	])('cancels the stream and resolves when the client leaves while %s', async (_, size) => {
		const { socket, transport, disconnect } = createSocket();
		const cancel = vi.fn();
		const stream = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					if (size > 0) controller.enqueue(new Uint8Array(size));
					return size > 0 ? undefined : new Promise(() => {});
				},
				cancel,
			},
			{ highWaterMark: 0 },
		);

		const sent = socket.sendStream(stream);
		await vi.waitFor(() => expect(transport.sent).toBe(size > 0 ? 1 : 0));
		disconnect();

		await expect(sent).resolves.toBeUndefined();
		expect(cancel).toHaveBeenCalledOnce();
	});

	it('rejects when the stream fails', async () => {
		const { socket } = createSocket();
		const stream = new ReadableStream<Uint8Array>({ start: (controller) => controller.error(new Error('source')) });

		await expect(socket.sendStream(stream)).rejects.toThrow('source');
	});
});
