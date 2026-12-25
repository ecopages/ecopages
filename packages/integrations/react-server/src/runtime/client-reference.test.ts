import { memo } from 'react';
import { describe, expect, it } from 'vitest';
import { installModuleRequire, markClientReference } from './client-reference.ts';

type Reference = { $$id: string; $$name: string };

const requireModule = (id: string) =>
	(globalThis as unknown as { parcelRequire: (id: string) => Record<string, unknown> }).parcelRequire(id);

describe('markClientReference', () => {
	installModuleRequire();

	it('keeps the function itself, so ordinary React renders it as before', () => {
		const Button = () => null;
		expect(markClientReference(Button, 'm1', 'Button')).toBe(Button);
		expect(requireModule('m1').Button).toBe(Button);
		expect(markClientReference(Button, 'm1', 'Button')).toBe(Button);
	});

	it('wraps a memo component and one another module already marked', () => {
		const Button = markClientReference(() => null, 'library', 'Button');
		const Again = markClientReference(Button, 'm2', 'Again') as unknown as Reference;
		expect(Again).not.toBe(Button);
		expect([Again.$$id, Again.$$name]).toEqual(['m2', 'Again']);
		expect((Button as unknown as Reference).$$id).toBe('library');
		expect(
			typeof markClientReference(
				memo(() => null),
				'm2',
				'Memo',
			),
		).toBe('function');
	});

	it('leaves other exports alone and names a module nobody registered', () => {
		expect(markClientReference(3, 'm3', 'LIMIT')).toBe(3);
		expect(() => requireModule('m3')).toThrow(/No client module is registered as "m3"/);
	});
});
