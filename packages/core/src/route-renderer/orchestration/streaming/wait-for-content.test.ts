import { getEventListeners } from 'node:events';
import { setImmediate as nextTask } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { waitForContent } from './wait-for-content.ts';

/** A delivery that counts how often its signal was read, since a read starts the time limit. */
function createDelivery(controller = new AbortController()) {
	const read = vi.fn(() => controller.signal);
	return {
		controller,
		read,
		delivery: {
			get signal() {
				return read();
			},
		},
	};
}

describe('waitForContent', () => {
	it('returns content that needs no waiting without starting the time limit, also after an abort', async () => {
		const { controller, delivery, read } = createDelivery();
		controller.abort(new Error('late'));

		expect(await waitForContent('ready', delivery)).toBe('ready');
		expect(await waitForContent(Promise.resolve('ready'), delivery)).toBe('ready');
		await nextTask();
		expect(read).not.toHaveBeenCalled();
	});

	it('fails with the reason of the abort while the content is pending, and ignores how it ends', async () => {
		const { controller, delivery } = createDelivery();
		const content = Promise.withResolvers<string>();
		const waiting = waitForContent(content.promise, delivery);
		const reason = new Error('time limit');
		await nextTask();

		controller.abort(reason);

		await expect(waiting).rejects.toBe(reason);
		content.reject(new Error('ignored'));
		await nextTask();
	});

	it('fails when the abort came before the wait', async () => {
		const { controller, delivery } = createDelivery();
		const reason = new Error('client left');
		controller.abort(reason);

		await expect(waitForContent(new Promise(() => {}), delivery)).rejects.toBe(reason);
	});

	it('leaves no listener behind', async () => {
		const { controller, delivery } = createDelivery();
		const content = Promise.withResolvers<string>();
		const waiting = waitForContent(content.promise, delivery);
		await nextTask();
		expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1);

		content.resolve('ready');

		expect(await waiting).toBe('ready');
		expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
	});

	it('waits without a limit for a render that has no delivery', async () => {
		expect(await waitForContent(Promise.resolve('ready'), undefined)).toBe('ready');
	});
});
