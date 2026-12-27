import { expect, it } from 'vitest';
import { describeProps } from './describe-props.ts';

const sample = () => ({ label: 'a', count: 1, tags: ['x', { deep: null }], at: new Date(0), none: undefined });

it('is the same for equal props, whatever their children are', () => {
	expect(describeProps(sample())).toBe(describeProps(sample()));
	expect(describeProps({ ...sample(), children: 'one' })).toBe(describeProps({ ...sample(), children: 'two' }));
});

it.each([
	['a number and its text', { a: 1 }, { a: '1' }],
	['NaN and null', { a: Number.NaN }, { a: null }],
	['a missing value and undefined', {}, { a: undefined }],
	['a date and its text', { a: new Date(0) }, { a: new Date(0).toJSON() }],
	['a list and an object', { a: ['x'] }, { a: { 0: 'x' } }],
	['text that looks like a second prop', { a: 'x","b": string "y' }, { a: 'x', b: 'y' }],
	['children and none', { a: 1, children: undefined }, { a: 1 }],
])('tells %s apart', (_name, first, second) => {
	expect(describeProps(first)).not.toBe(describeProps(second));
});

it('has no text for a value nothing can compare', () => {
	const cycle: Record<string, unknown> = {};
	cycle.self = cycle;

	for (const value of [() => 1, Symbol('a'), new Map([[1, 2]]), new URL('http://a.b'), cycle, [() => 1]]) {
		expect(describeProps({ value })).toBeUndefined();
	}
});

it('does not read the children', () => {
	const props = {
		get children(): never {
			throw new Error('read');
		},
	};

	expect(describeProps(props)).toBeDefined();
});
