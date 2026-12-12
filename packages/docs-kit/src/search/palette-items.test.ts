import { describe, expect, it } from 'vitest';
import { toPaletteItems } from './palette-items.ts';
import type { SearchHit } from './types.ts';

const hit = (fields: Partial<SearchHit>): SearchHit => ({
	id: 'guides/forms',
	url: '/docs/guides/forms',
	anchor: '',
	page: 'Forms',
	heading: 'Forms',
	section: 'Guides',
	snippet: '',
	score: 1,
	...fields,
});

describe('toPaletteItems', () => {
	it("puts a page's badge label after the item label, under either grouping", () => {
		const hits = [
			hit({ badge: 'Experimental' }),
			hit({ id: 'guides/forms#fields', anchor: 'fields', heading: 'Fields', badge: 'Experimental' }),
			hit({ id: 'guides/tables', page: 'Tables', heading: 'Tables' }),
		];

		expect(toPaletteItems(hits, 'page').map((item) => item.label)).toEqual([
			'Forms (Experimental)',
			'Fields (Experimental)',
			'Tables',
		]);
		expect(toPaletteItems(hits, 'section')[1]!.label).toBe('Forms: Fields (Experimental)');
	});
});
