import { describe, expect, it } from 'vitest';
import { serverComponents } from './plugin.ts';

describe('the limits of serverComponents()', () => {
	it.each<[string, Record<string, unknown>, RegExp]>([
		['a time without end', { timeoutMs: Number.POSITIVE_INFINITY }, /timeoutMs .*milliseconds.*got Infinity/],
		['a time no timer takes', { timeoutMs: 2 ** 31 }, /timeoutMs/],
		['no time', { timeoutMs: 0 }, /timeoutMs/],
		['a size with a unit', { maxBodySize: '100kb' }, /maxBodySize .*bytes.*got '100kb'/],
		['a size that is no number', { maxBodySize: Number.NaN }, /maxBodySize/],
	])('refuse %s', (_name, functions, message) => {
		expect(() => serverComponents({ functions })).toThrow(message);
	});

	it('accept whole numbers and nothing', () => {
		expect(() => serverComponents({ functions: { timeoutMs: 1, maxBodySize: 1024 } })).not.toThrow();
		expect(() => serverComponents()).not.toThrow();
	});
});
