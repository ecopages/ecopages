import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { appLogger } from '../../../global/app-logger.ts';
import { createEcopagesSocket, OUTGOING_BUFFER_LIMIT_BYTES, STREAM_BUFFER_LIMIT_BYTES } from './websocket-lifecycle.ts';

function createSocket() {
	const connection = new AbortController();
	const transport = {
		sent: 0,
		bufferedAmount: 0,
		isOpen: true,
		closed: connection.signal,
		close: vi.fn(),
		send: vi.fn(),
		terminate: vi.fn(() => void (transport.isOpen = false)),
		stopReceiving: vi.fn(),
		warnOnce: vi.fn(),
	};
	transport.send.mockImplementation((data: string | Uint8Array) => {
		transport.sent += 1;
		transport.bufferedAmount += data.length;
	});
	const socket = createEcopagesSocket(transport, { kind: '/ws', params: {}, search: {}, context: undefined });
	const disconnect = () => {
		transport.isOpen = false;
		connection.abort();
	};
	return { socket, transport, disconnect };
}

describe('send', () => {
	it('ends a connection with more than the limit waiting to be written, logs it once and adds no more', () => {
		const { socket, transport } = createSocket();

		socket.send(new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES));
		socket.send(new Uint8Array(1));
		expect(transport.terminate).not.toHaveBeenCalled();
		socket.send('over');
		socket.send('again');

		expect(transport.sent).toBe(2);
		expect(transport.terminate).toHaveBeenCalledOnce();
		expect(transport.stopReceiving).toHaveBeenCalledOnce();
		expect(transport.warnOnce).toHaveBeenCalledOnce();
	});

	it('sends a single message larger than the limit', () => {
		const { socket, transport } = createSocket();

		socket.send(new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES * 2));

		expect(transport.sent).toBe(1);
		expect(transport.terminate).not.toHaveBeenCalled();
	});

	it('applies the limit to what waited behind a Blob', async () => {
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const { socket, transport } = createSocket();
		transport.bufferedAmount = OUTGOING_BUFFER_LIMIT_BYTES;

		socket.send(new Blob(['x']));
		socket.send('after');

		await vi.waitFor(() => expect(transport.terminate).toHaveBeenCalledOnce());
		expect(transport.sent).toBe(1);
	});
});

describe('send behind a Blob', () => {
	/** A Blob whose read ends when the test says so. */
	function heldBlob() {
		const read = Promise.withResolvers<ArrayBuffer>();
		const blob = new Blob(['x']);
		blob.arrayBuffer = () => read.promise;
		return { blob, read };
	}

	it.each([
		['bytes', () => new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES / 4)],
		['text', () => '中'.repeat(OUTGOING_BUFFER_LIMIT_BYTES / 8)],
		['Blobs', () => new Blob([new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES / 4)])],
	])('ends the connection once the %s waiting for a read are over the limit', (_name, message) => {
		const { socket, transport } = createSocket();
		const { blob } = heldBlob();
		socket.send(blob);

		for (let index = 0; index < 6; index += 1) socket.send(message());

		expect(transport.terminate).toHaveBeenCalledOnce();
		expect(transport.warnOnce).toHaveBeenCalledOnce();
	});

	it('takes no message after close(), so what waits behind a Blob still goes out', async () => {
		const { socket, transport } = createSocket();
		const { blob, read } = heldBlob();
		socket.send(blob);
		socket.send(new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES));
		socket.close();

		socket.send(new Uint8Array(1));
		socket.send(new Uint8Array(1));
		read.resolve(new ArrayBuffer(1));

		await vi.waitFor(() => expect(transport.close).toHaveBeenCalledOnce());
		expect(transport.sent).toBe(2);
		expect(transport.terminate).not.toHaveBeenCalled();
	});

	it.each([
		['the Blob was read', (read: PromiseWithResolvers<ArrayBuffer>) => read.resolve(new ArrayBuffer(1))],
		['the read failed', (read: PromiseWithResolvers<ArrayBuffer>) => read.reject(new Error('gone'))],
	])('stops counting what waited once %s', async (_name, end) => {
		vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const { socket, transport } = createSocket();
		transport.send.mockImplementation(() => {});

		for (let round = 0; round < 3; round += 1) {
			const { blob, read } = heldBlob();
			socket.send(blob);
			socket.send(new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES / 2));
			socket.send(new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES / 2));
			end(read);
			await new Promise((resolve) => setTimeout(resolve));
		}

		expect(transport.terminate).not.toHaveBeenCalled();
	});
});

describe('close', () => {
	it.each([999, 1004, 1005, 1006, 1015, 2999, 5000, 1000.5])(
		'throws for the code %s before the connection is touched',
		(code) => {
			const { socket, transport } = createSocket();

			expect(() => socket.close(code)).toThrow(`Invalid WebSocket close code ${code}`);

			expect(transport.stopReceiving).not.toHaveBeenCalled();
			expect(transport.close).not.toHaveBeenCalled();
		},
	);

	it('throws for a reason over 123 bytes before the connection is touched', () => {
		const { socket, transport } = createSocket();

		expect(() => socket.close(1000, 'é'.repeat(62))).toThrow('at most 123 bytes');

		expect(transport.stopReceiving).not.toHaveBeenCalled();
	});

	it.each([undefined, 1000, 1001, 1008, 1011, 1014, 3000, 4999])('closes with the code %s', (code) => {
		const { socket, transport } = createSocket();

		socket.close(code, 'é'.repeat(61));

		expect(transport.close).toHaveBeenCalledOnce();
	});
});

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

	const oneChunk = () =>
		new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array(STREAM_BUFFER_LIMIT_BYTES));
				controller.close();
			},
		});

	it('waits for a large message sent before it, without ending the connection', async () => {
		vi.useFakeTimers();
		onTestFinished(() => void vi.useRealTimers());
		const { socket, transport } = createSocket();
		socket.send(new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES + 1));

		const sent = socket.sendStream(oneChunk());
		await vi.advanceTimersByTimeAsync(1000);
		expect(transport.sent).toBe(1);
		transport.bufferedAmount = 0;
		await vi.advanceTimersByTimeAsync(1000);
		await sent;

		expect(transport.sent).toBe(2);
		expect(transport.terminate).not.toHaveBeenCalled();
	});

	it('never takes a stalled connection over the limit, however many streams run at once', async () => {
		vi.useFakeTimers();
		onTestFinished(() => void vi.useRealTimers());
		const { socket, transport, disconnect } = createSocket();

		const sent = Array.from({ length: 40 }, () => socket.sendStream(oneChunk()));
		await vi.advanceTimersByTimeAsync(5000);

		expect(transport.bufferedAmount).toBeLessThanOrEqual(STREAM_BUFFER_LIMIT_BYTES * 2);
		expect(transport.terminate).not.toHaveBeenCalled();
		disconnect();
		await vi.advanceTimersByTimeAsync(1000);
		await Promise.all(sent);
	});

	it('cancels the stream once the connection is closing', async () => {
		const { socket, transport } = createSocket();
		const cancel = vi.fn();
		transport.isOpen = false;

		await socket.sendStream(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1)), cancel }));

		expect(cancel).toHaveBeenCalledOnce();
		expect(transport.sent).toBe(0);
	});

	it('rejects when the stream fails', async () => {
		const { socket } = createSocket();
		const stream = new ReadableStream<Uint8Array>({ start: (controller) => controller.error(new Error('source')) });

		await expect(socket.sendStream(stream)).rejects.toThrow('source');
	});
});
