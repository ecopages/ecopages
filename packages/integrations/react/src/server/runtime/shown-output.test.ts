import { expect, it } from 'vitest';
import { nextRequest, showRefreshed, type ShownOutput } from './shown-output.ts';

const page = {} as Document;
const output = (partKey: string, from: Document | undefined = page): ShownOutput => ({
	root: Promise.resolve(partKey),
	partKey,
	from,
	request: nextRequest(),
});

it('shows the answer of a refresh', () => {
	const first = output('product-1');
	const refreshed = output('product-1');

	expect(showRefreshed(first, refreshed)).toBe(refreshed);
});

it('drops an answer for other props, for another page and from before the props came back', () => {
	const early = output('product-1');
	const other = output('product-2');
	const again = output('product-1');

	expect(showRefreshed(other, early)).toBe(other);
	expect(showRefreshed(again, early)).toBe(again);
	expect(showRefreshed(again, output('product-1', {} as Document))).toBe(again);
});

it('keeps the last of two refreshes, whichever answers first', () => {
	const first = output('product-1');
	const earlier = output('product-1');
	const later = output('product-1');

	expect([earlier, later].reduce(showRefreshed, first)).toBe(later);
	expect([later, earlier].reduce(showRefreshed, first)).toBe(later);
});
