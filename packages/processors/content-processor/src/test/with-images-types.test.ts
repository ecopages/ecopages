import { describe, expect, expectTypeOf, it } from 'vitest';
import type { WithImages } from '../types.ts';

type Image = { readonly src: string };
type Entry<T extends Record<string, unknown>> = WithImages<T, 'cover', Image>;

describe('WithImages', () => {
	it('types an image field of a collection without an entry type', () => {
		const cover = (entry: Entry<Record<string, unknown>>) => entry.cover;

		expectTypeOf(cover).returns.toEqualTypeOf<Image | undefined>();
		expect(cover({})).toBeUndefined();
	});

	it('adds an image field the entry type does not declare', () => {
		const cover = (entry: Entry<{ title: string }>) => entry.cover;

		expectTypeOf(cover).returns.toEqualTypeOf<Image | undefined>();
		expect(cover({ title: 'A' })).toBeUndefined();
	});

	it('keeps a field the entry type declares as strict as it is', () => {
		expectTypeOf<Entry<{ cover: string }>['cover']>().toEqualTypeOf<Image>();
		expectTypeOf<Entry<{ cover: string | null }>['cover']>().toEqualTypeOf<Image | null>();
		expectTypeOf<Entry<{ cover?: string }>['cover']>().toEqualTypeOf<Image | undefined>();
		expectTypeOf<Entry<{ cover: string; [key: string]: unknown }>['cover']>().toEqualTypeOf<Image>();
		expectTypeOf<Entry<{ title: string }>['title']>().toEqualTypeOf<string>();

		// @ts-expect-error a required image field cannot be left out
		const missing: Entry<{ cover: string }> = {};
		expect(missing).toEqual({});
	});
});
