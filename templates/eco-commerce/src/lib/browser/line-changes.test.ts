import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LineChanges } from './line-changes.ts';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

test('changes of two lines made within the rest are both sent', async () => {
	const sent: Array<[string, number]> = [];
	const changes = new LineChanges(async (variantId, quantity) => void sent.push([variantId, quantity]));

	changes.sendAfterRest('chair', 2);
	changes.sendAfterRest('lamp', 5);
	await vi.runAllTimersAsync();

	expect(sent).toEqual([
		['chair', 2],
		['lamp', 5],
	]);
});

test('a run of changes of one line sends the last one', async () => {
	const sent: number[] = [];
	const changes = new LineChanges(async (_variantId, quantity) => void sent.push(quantity));

	changes.sendAfterRest('chair', 2);
	changes.sendAfterRest('chair', 3);
	await vi.runAllTimersAsync();

	expect(sent).toEqual([3]);
});

test('removing a line drops its change that still rests', async () => {
	const sent: number[] = [];
	const changes = new LineChanges(async (_variantId, quantity) => void sent.push(quantity));

	changes.sendAfterRest('chair', 2);
	await changes.sendNow('chair', 0);
	await vi.runAllTimersAsync();

	expect(sent).toEqual([0]);
});

test('a change waits for the answer to the previous one', async () => {
	const sent: number[] = [];
	let answerFirst!: () => void;
	const firstAnswer = new Promise<void>((resolve) => (answerFirst = resolve));
	const changes = new LineChanges(async (_variantId, quantity) => {
		sent.push(quantity);
		if (quantity === 1) await firstAnswer;
	});

	const first = changes.sendNow('chair', 1);
	const second = changes.sendNow('lamp', 2);
	await vi.runAllTimersAsync();
	expect(sent).toEqual([1]);

	answerFirst();
	await Promise.all([first, second]);
	expect(sent).toEqual([1, 2]);
});
