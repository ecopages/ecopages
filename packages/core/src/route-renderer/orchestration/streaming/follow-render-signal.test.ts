import { getEventListeners } from 'node:events';
import { setImmediate as nextTask } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { followRenderSignal } from './follow-render-signal.ts';

/** A delivery that counts how often its signal was read, since a read starts the time limit. */
function createDelivery() {
	const limit = new AbortController();
	const client = new AbortController();
	const read = vi.fn(() => limit.signal);
	return {
		limit,
		client,
		read,
		delivery: {
			clientSignal: client.signal,
			get signal() {
				return read();
			},
		},
	};
}

describe('followRenderSignal', () => {
	it('reads the signal of core only once the render waited a task', async () => {
		const { delivery, limit, read } = createDelivery();
		const { signal } = followRenderSignal(delivery);

		expect(read).not.toHaveBeenCalled();
		await nextTask();
		limit.abort(new Error('time limit'));

		expect(read).toHaveBeenCalledOnce();
		expect(signal.reason).toBe(limit.signal.reason);
	});

	it('aborts with the reason of a client that leaves before that', () => {
		const { delivery, client, read } = createDelivery();
		const { signal } = followRenderSignal(delivery);

		client.abort(new Error('left'));

		expect(signal.reason).toBe(client.signal.reason);
		expect(read).not.toHaveBeenCalled();
	});

	it('is aborted from the start for a client that already left', () => {
		const { delivery, client } = createDelivery();
		client.abort(new Error('left'));

		expect(followRenderSignal(delivery).signal.reason).toBe(client.signal.reason);
	});

	it('takes over a limit that passed before the render', async () => {
		const { delivery, limit } = createDelivery();
		limit.abort(new Error('time limit'));
		const { signal } = followRenderSignal(delivery);

		expect(signal.aborted).toBe(false);
		await nextTask();

		expect(signal.reason).toBe(limit.signal.reason);
	});

	it('neither reads nor listens after it is stopped', async () => {
		const { delivery, limit, client, read } = createDelivery();
		const early = followRenderSignal(delivery);
		early.stop();
		await nextTask();
		expect(read).not.toHaveBeenCalled();

		const late = followRenderSignal(delivery);
		await nextTask();
		late.stop();

		expect(getEventListeners(limit.signal, 'abort')).toHaveLength(0);
		expect(getEventListeners(client.signal, 'abort')).toHaveLength(0);
	});

	it('can be aborted by the render itself, also with no delivery', () => {
		const { signal, abort } = followRenderSignal(undefined);
		const reason = new Error('the view failed');

		abort(reason);

		expect(signal.reason).toBe(reason);
	});
});
