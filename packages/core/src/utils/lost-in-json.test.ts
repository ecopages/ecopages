import { expect, it } from 'vitest';
import { findLostInJson } from './lost-in-json.ts';

class Price {
	amount = 1;
}

const loop: Record<string, unknown> = {};
loop.self = loop;

it.each([
	[{ d: new Date(0) }, 'a Date as props.d'],
	[{ m: new Map() }, 'a Map as props.m'],
	[{ n: Number.NaN }, 'NaN as props.n'],
	[{ f: () => {} }, 'a function as props.f'],
	[{ id: 1n }, 'a bigint as props.id'],
	[{ rows: [{ price: new Price() }] }, 'a Price as props.rows.0.price'],
	[{ list: [1, undefined] }, 'undefined in an array as props.list.1'],
	[loop, 'an object that holds itself as props.self'],
])('names what JSON loses in %o', (props, lost) => {
	expect(findLostInJson(props, 'props')).toBe(lost);
});

it('finds nothing in what JSON keeps', () => {
	const shared = { a: 1 };
	const props = { text: '', none: null, gone: undefined, list: [shared, shared], bare: Object.create(null) };

	expect(findLostInJson(props, 'props')).toBeUndefined();
});
