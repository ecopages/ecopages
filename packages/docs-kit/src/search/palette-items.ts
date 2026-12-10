import type { CommandPaletteItem } from '@ecopages/radiant-ui/command-palette';
import { searchHitHref, type SearchHit } from './types.ts';

/** The most results the palette lists for a query. */
export const DOCS_SEARCH_MAX_RESULTS = 20;

/** How results are grouped: under their page, or under their sidebar section. */
export type DocsSearchGroupBy = 'page' | 'section';

/** The palette items for `hits`, in rank order, so each group comes where its best hit ranks. */
export function toPaletteItems(hits: readonly SearchHit[], groupBy: DocsSearchGroupBy): CommandPaletteItem[] {
	return hits.slice(0, DOCS_SEARCH_MAX_RESULTS).map((hit) => ({
		id: hit.id,
		label: groupBy === 'page' || !hit.anchor ? hit.heading : `${hit.page}: ${hit.heading}`,
		description: hit.snippet || undefined,
		group: groupBy === 'page' ? hit.page : hit.section,
		href: searchHitHref(hit),
	}));
}
