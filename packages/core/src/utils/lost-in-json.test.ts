import { expect, it } from 'vitest';
import { findLostInJson } from './lost-in-json.ts';

class Price {
	amount = 1;
}

const loop: Record<string, unknown> = {};
loop.self = loop;

it.each([
	[{ d: new Date(0) }, 'a Date', 'props.d'],
	[{ m: new Map() }, 'a Map', 'props.m'],
	[{ n: Number.NaN }, 'NaN', 'props.n'],
	[{ f: () => {} }, 'a function', 'props.f'],
	[{ id: 1n }, 'a bigint', 'props.id'],
	[{ rows: [{ price: new Price() }] }, 'a Price', 'props.rows.0.price'],
	[{ price: new (class {})() }, 'a class instance', 'props.price'],
	[{ list: [1, undefined] }, 'undefined in an array', 'props.list.1'],
	[loop, 'an object that holds itself', 'props.self'],
])('names what JSON loses in %o', (props, what, path) => {
	expect(findLostInJson(props, 'props')).toEqual({ what, path });
});

it('finds nothing in what JSON keeps', () => {
	const shared = { a: 1 };
	const props = { text: '', none: null, gone: undefined, list: [shared, shared], bare: Object.create(null) };

	expect(findLostInJson(props, 'props')).toBeUndefined();
});
