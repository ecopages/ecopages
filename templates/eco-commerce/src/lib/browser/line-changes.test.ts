import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CartJson } from '@/lib/storefront/json';
import { LineChanges, type LineChangesDeps } from './line-changes.ts';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

const cart = { lines: [] } as unknown as CartJson;

/** A queue that records what it does, whose store answers each change with `answer`. */
function recordedChanges(answer: LineChangesDeps['send'] = async () => cart) {
	const log: string[] = [];
	const changes = new LineChanges({
		send: async (variantId, quantity) => {
			log.push(`send ${variantId} ${quantity}`);
			return answer(variantId, quantity);
		},
		show: () => void log.push('show'),
		refuse: (reason) => void log.push(`refuse ${reason}`),
	});
	return { log, changes };
}

test('changes of two lines made within the rest are both sent, and the cart shows once', async () => {
	const { log, changes } = recordedChanges();

	changes.saveAfterRest('chair', 2);
	await vi.advanceTimersByTimeAsync(300);
	changes.saveAfterRest('lamp', 5);
	await vi.runAllTimersAsync();

	expect(log).toEqual(['send chair 2', 'send lamp 5', 'show']);
});

test('a run of changes of one line sends the last one', async () => {
	const { log, changes } = recordedChanges();

	changes.saveAfterRest('chair', 2);
	changes.saveAfterRest('chair', 3);
	await vi.runAllTimersAsync();

	expect(log).toEqual(['send chair 3', 'show']);
});

test('removing a line drops its change that still rests', async () => {
	const { log, changes } = recordedChanges();

	changes.saveAfterRest('chair', 2);
	await changes.save('chair', 0);
	await vi.runAllTimersAsync();

	expect(log).toEqual(['send chair 0', 'show']);
});

test('a change waits for the answer to the previous one, and the cart shows after the last', async () => {
	let answerFirst!: (answer: CartJson) => void;
	const { log, changes } = recordedChanges((variantId) =>
		variantId === 'chair' ? new Promise((resolve) => (answerFirst = resolve)) : Promise.resolve(cart),
	);

	const both = Promise.all([changes.save('chair', 1), changes.save('lamp', 2)]);
	await vi.runAllTimersAsync();
	expect(log).toEqual(['send chair 1']);

	answerFirst(cart);
	await both;
	expect(log).toEqual(['send chair 1', 'send lamp 2', 'show']);
});

test('a newer change of a line that waits takes its place', async () => {
	let answerFirst!: (answer: CartJson) => void;
	const { log, changes } = recordedChanges((variantId) =>
		variantId === 'chair' ? new Promise((resolve) => (answerFirst = resolve)) : Promise.resolve(cart),
	);

	const all = Promise.all([changes.save('chair', 1), changes.save('lamp', 2), changes.save('lamp', 0)]);
	await vi.runAllTimersAsync();
	answerFirst(cart);
	await all;

	expect(log).toEqual(['send chair 1', 'send lamp 0', 'show']);
});

test('leaving sends each change that rests or waits at once, and never again', async () => {
	let answerFirst!: (answer: CartJson) => void;
	const { log, changes } = recordedChanges((variantId) =>
		variantId === 'chair' ? new Promise((resolve) => (answerFirst = resolve)) : Promise.resolve(cart),
	);
	void changes.save('chair', 2);
	await vi.advanceTimersByTimeAsync(0);
	void changes.save('lamp', 5);
	changes.saveAfterRest('sofa', 3);

	changes.sendNow();
	expect(log).toEqual(['send chair 2', 'send lamp 5', 'send sofa 3']);

	void changes.save('lamp', 6);
	answerFirst(cart);
	await vi.runAllTimersAsync();
	expect(log).toEqual(['send chair 2', 'send lamp 5', 'send sofa 3', 'send lamp 6', 'show']);
});

test('a refused change is reported, and the changes after it are still sent', async () => {
	const { log, changes } = recordedChanges(async (variantId) => (variantId === 'chair' ? { error: 'full' } : cart));

	await Promise.all([changes.save('chair', 1), changes.save('lamp', 2)]);

	expect(log).toContain('refuse full');
	expect(log.filter((entry) => entry !== 'refuse full')).toEqual(['send chair 1', 'send lamp 2', 'show']);
});
