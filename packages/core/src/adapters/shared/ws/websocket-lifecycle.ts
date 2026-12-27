import { appLogger } from '../../../global/app-logger.ts';
import type {
	EcopagesSocket,
	OutgoingWebSocketMessage,
	PageQuery,
	WebSocketCloseInfo,
} from '../../../types/contracts.ts';

/**
 * How many bytes a connection may have waiting to be written when a message is sent. Past it the client is not reading,
 * and the connection is ended.
 */
export const OUTGOING_BUFFER_LIMIT_BYTES = 16 * 1024 * 1024;

/** How many bytes a connection may have waiting to be written before `sendStream` stops reading its stream. */
export const STREAM_BUFFER_LIMIT_BYTES = 1024 * 1024;

/** The first and the longest pause between two looks at how much a stalled client has left to receive. */
const STREAM_BUFFER_POLL_MS = { first: 10, longest: 500 } as const;

/**
 * @remarks
 * Adapters expose their raw socket through the
 * {@link OutgoingWebSocketMessage} contract and supply only the transport;
 * {@link createEcopagesSocket} owns message normalization, order and stream forwarding.
 */
export interface WebSocketSendTransport {
	send(data: string | Uint8Array): void;
	close(code?: number, reason?: string): void;
	/** Ends the connection without a close frame. */
	terminate(): void;
	/** Drops what the client sends from now on. */
	stopReceiving(): void;
	/** Whether a message passed to `send` can still reach the client. */
	readonly isOpen: boolean;
	/** The bytes passed to `send` that have not left the process yet. */
	readonly bufferedAmount: number;
	/** Aborts once the connection is closed. */
	readonly closed: AbortSignal;
	/** Logs a warning a client can cause once, so that reconnecting does not fill the log. */
	warnOnce(message: string): void;
}

function toFrame(message: Exclude<OutgoingWebSocketMessage, Blob>): string | Uint8Array {
	if (typeof message === 'string' || message instanceof Uint8Array) return message;
	if (message instanceof ArrayBuffer) return new Uint8Array(message);
	return new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
}

/**
 * Fails on a close code or reason that cannot be sent.
 *
 * @remarks
 * Checked here since `ws` throws only after it has started to close, which leaves the connection open and unable to
 * receive, and since a close that waits for a `Blob` would throw where the app cannot catch it.
 */
function assertCloseArguments(code: number | undefined, reason: string | undefined): void {
	if (code === undefined) return;
	const isSendable =
		Number.isInteger(code) &&
		((code >= 1000 && code <= 1014 && (code < 1004 || code > 1006)) || (code >= 3000 && code <= 4999));
	if (!isSendable) {
		throw new RangeError(
			`Invalid WebSocket close code ${code}: use 1000, or a code of your own from 3000 to 4999.`,
		);
	}
	if (reason !== undefined && Buffer.byteLength(reason) > 123) {
		throw new RangeError('A WebSocket close reason can be at most 123 bytes of UTF-8.');
	}
}

/**
 * Sends the messages of one connection in the order they were passed in.
 *
 * @remarks
 * A `Blob` is read asynchronously, so whatever follows one, a close included, waits until it is read. Without a `Blob`
 * ahead of it a message is sent at once. A `Blob` that cannot be read, such as one backed by a deleted file, is logged
 * and left out.
 *
 * A message is not added to a connection that already has more than {@link OUTGOING_BUFFER_LIMIT_BYTES} waiting, in the
 * transport or behind a `Blob` being read: the connection is terminated, since a close frame would only wait behind the
 * rest. The limit is checked before adding, so one message of any size goes out.
 */
class OutgoingMessages {
	private pending: Promise<void> | undefined;
	/** Bytes of the messages that wait behind a `Blob` being read. */
	private queuedBytes = 0;
	private closing = false;
	private readonly transport: WebSocketSendTransport;
	private readonly kind: string;

	constructor(transport: WebSocketSendTransport, kind: string) {
		this.transport = transport;
		this.kind = kind;
	}

	send(message: OutgoingWebSocketMessage): void {
		if (this.closing) return;
		if (!this.pending) {
			if (message instanceof Blob) this.enqueue(() => this.transmitBlob(message));
			else this.transmit(toFrame(message));
			return;
		}
		if (!this.hasRoom(this.transport.bufferedAmount + this.queuedBytes)) return;
		const frame = message instanceof Blob ? message : toFrame(message);
		const copy = typeof frame === 'string' || frame instanceof Blob ? frame : frame.slice();
		const size = copy instanceof Blob ? copy.size : Buffer.byteLength(copy);
		this.queuedBytes += size;
		this.enqueue(() => {
			this.queuedBytes -= size;
			return copy instanceof Blob ? this.transmitBlob(copy) : this.transmit(copy);
		});
	}

	close(code?: number, reason?: string): void {
		assertCloseArguments(code, reason);
		this.closing = true;
		this.transport.stopReceiving();
		if (this.pending) this.enqueue(() => this.transport.close(code, reason));
		else this.transport.close(code, reason);
	}

	get isOpen(): boolean {
		return this.transport.isOpen;
	}

	/** Whether a stream has to wait before its next chunk. */
	get isBacklogged(): boolean {
		return this.isOpen && (this.pending !== undefined || this.transport.bufferedAmount > STREAM_BUFFER_LIMIT_BYTES);
	}

	/** Waits until the connection is no longer backlogged. */
	async drain(): Promise<void> {
		await this.pending;
		let pause: number = STREAM_BUFFER_POLL_MS.first;
		while (this.isOpen && this.transport.bufferedAmount > STREAM_BUFFER_LIMIT_BYTES) {
			await new Promise((resolve) => setTimeout(resolve, pause));
			pause = Math.min(pause * 2, STREAM_BUFFER_POLL_MS.longest);
		}
	}

	private async transmitBlob(blob: Blob): Promise<void> {
		if (!this.transport.isOpen) return;
		this.transmit(new Uint8Array(await blob.arrayBuffer()));
	}

	private transmit(frame: string | Uint8Array): void {
		if (this.hasRoom(this.transport.bufferedAmount)) this.transport.send(frame);
	}

	/** Whether an open connection with `waitingBytes` may take one more message; over the limit, ends it. */
	private hasRoom(waitingBytes: number): boolean {
		const { transport } = this;
		if (!transport.isOpen) return false;
		if (waitingBytes <= OUTGOING_BUFFER_LIMIT_BYTES) return true;
		transport.warnOnce(
			`[WS:${this.kind}] ended a connection whose client does not read: more than ${OUTGOING_BUFFER_LIMIT_BYTES} bytes were waiting to be sent. Logged once per route.`,
		);
		transport.stopReceiving();
		transport.terminate();
		return false;
	}

	private enqueue(task: () => void | Promise<void>): void {
		const queued: Promise<void> = (this.pending ?? Promise.resolve())
			.then(task)
			.catch((error) => appLogger.error(`[WS:${this.kind}] send failed:`, error as Error))
			.then(() => {
				if (this.pending === queued) this.pending = undefined;
			});
		this.pending = queued;
	}
}

/**
 * Sends each chunk of `stream` as a binary frame.
 *
 * @remarks
 * A chunk is sent, and the next one read, only while at most {@link STREAM_BUFFER_LIMIT_BYTES} wait to be written, so
 * a slow client slows the stream down, and a stream on its own never reaches {@link OUTGOING_BUFFER_LIMIT_BYTES}. The
 * buffer is polled, since `ws` has no drain event. Once the connection is closing or closed the stream is cancelled, and the returned promise resolves: the client leaving is no failure of
 * the caller, whose unhandled rejection would stop the process.
 */
async function forwardStream(
	stream: ReadableStream<Uint8Array>,
	outgoing: OutgoingMessages,
	closed: AbortSignal,
	kind: string,
): Promise<void> {
	const reader = stream.getReader();
	const cancel = () => {
		reader.cancel(closed.reason).catch((error) => {
			appLogger.error(`[WS:${kind}] cancelling a stream failed:`, error as Error);
		});
	};
	closed.addEventListener('abort', cancel, { once: true });
	if (closed.aborted) cancel();
	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done || closed.aborted) return;
			while (outgoing.isBacklogged) await outgoing.drain();
			if (!outgoing.isOpen) return cancel();
			if (value) outgoing.send(value);
			while (outgoing.isBacklogged) await outgoing.drain();
		}
	} finally {
		closed.removeEventListener('abort', cancel);
		reader.releaseLock();
	}
}

/**
 * @remarks
 * Owns outgoing-message dispatch and stream forwarding for every transport.
 */
export function createEcopagesSocket<TContext, TParams extends Record<string, string>>(
	transport: WebSocketSendTransport,
	meta: { kind: string; params: TParams; search: PageQuery; context: TContext },
): EcopagesSocket<TContext, TParams> {
	const outgoing = new OutgoingMessages(transport, meta.kind);
	return {
		kind: meta.kind,
		params: meta.params,
		search: meta.search,
		context: meta.context,
		send: (message) => outgoing.send(message),
		sendStream: (stream) => forwardStream(stream, outgoing, transport.closed, meta.kind),
		close: (code, reason) => outgoing.close(code, reason),
	};
}

export function toWebSocketCloseInfo(code: number, reason: string): WebSocketCloseInfo {
	return {
		code,
		reason,
		wasClean: code === 1000 || code === 1001,
	};
}

/**
 * Calls an app's hook and logs its failure, thrown or rejected.
 *
 * @remarks
 * A hook never throws into the listeners of the socket, and the connection stays open after its failure.
 */
export async function runWebSocketHook(
	kind: string,
	hookName: string,
	hook: () => void | Promise<void>,
): Promise<void> {
	try {
		await hook();
	} catch (error) {
		appLogger.error(`[WS:${kind}] ${hookName} failed:`, error as Error);
	}
}

/** How much a connection may hold back for a pending `onConnect`; a larger message limit raises `bytes` to itself. */
export const HELD_MESSAGES_LIMIT = { count: 1000, bytes: 1024 * 1024 } as const;

/**
 * Holds the events of a connection until its `onConnect` has finished, then passes them on: messages first, then the
 * end of the connection. After {@link refuseMessages} no message is passed on.
 *
 * @remarks
 * Held here rather than by pausing the socket, which would not notice then that the client left.
 */
export class HeldWebSocketEvents {
	private pending = true;
	private refusing = false;
	private messages: Array<() => void> = [];
	private bytes = 0;
	private events: Array<() => void> = [];
	/** The bytes of messages it holds at most. */
	readonly byteLimit: number;

	/** @param maxMessageSize - The largest message of the connection, so that one such message can always be held. */
	constructor(maxMessageSize: number) {
		this.byteLimit = Math.max(HELD_MESSAGES_LIMIT.bytes, maxMessageSize);
	}

	/**
	 * Runs `deliver` now or once released, unless messages are refused. Returns `false`, and refuses messages from then
	 * on, when this one passes the limit.
	 */
	message(byteLength: number, deliver: () => void): boolean {
		if (this.refusing) return true;
		const unlessRefused = () => {
			if (!this.refusing) deliver();
		};
		if (!this.pending) {
			unlessRefused();
			return true;
		}
		this.messages.push(unlessRefused);
		this.bytes += byteLength;
		if (this.messages.length <= HELD_MESSAGES_LIMIT.count && this.bytes <= this.byteLimit) return true;
		this.refuseMessages();
		return false;
	}

	get isRefusing(): boolean {
		return this.refusing;
	}

	/** Drops the held messages and every later one. */
	refuseMessages(): void {
		this.refusing = true;
		this.dropMessages();
	}

	/** Runs `deliver` now, or once released and after the messages. */
	event(deliver: () => void): void {
		if (this.pending) this.events.push(deliver);
		else deliver();
	}

	dropMessages(): void {
		this.messages = [];
		this.bytes = 0;
	}

	release(): void {
		this.pending = false;
		for (const deliver of [...this.messages, ...this.events]) deliver();
		this.dropMessages();
		this.events = [];
	}
}
