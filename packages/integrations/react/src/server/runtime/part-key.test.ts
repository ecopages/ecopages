import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { getServerPartKey, hashPartText } from './part-key.ts';

describe('getServerPartKey', () => {
	it.each(['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(1000), 'né \u{1F600} \u2028'])(
		'hashes as SHA-256 does',
		(text) => {
			expect(hashPartText(text)).toBe(createHash('sha256').update(text).digest('hex').slice(0, 32));
		},
	);

	it('tells apart props that a 32-bit hash gives one key', () => {
		const id = 'src/product.tsx#Product';
		expect(getServerPartKey(id, { id: '1462789' })).not.toBe(getServerPartKey(id, { id: '1679192' }));
	});

	it('depends on the id and the props, not on the order of their names', () => {
		expect(getServerPartKey('a', { x: 1, y: 2 })).toBe(getServerPartKey('a', { y: 2, x: 1 }));
		expect(getServerPartKey('a', { x: 1 })).not.toBe(getServerPartKey('b', { x: 1 }));
	});
});
