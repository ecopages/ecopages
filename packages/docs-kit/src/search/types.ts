/**
 * One heading section of a page, the unit a search index stores and a result links to.
 *
 * @remarks
 * A docs site builds its records from Extraction (`searchIndexFile()` in `@ecopages/docs-kit/files`), so `anchor` is
 * the id the rendered heading has. A site that writes its records without Extraction, and renders no heading ids,
 * writes one record per page, with `anchor` `''`.
 */
export type SearchRecord = {
	/** Unique in the index: the page slug, then `#` and the anchor for a heading section. */
	id: string;
	/** The page URL, as the site's URL helper gives it, without a fragment. */
	url: string;
	/** The heading id the result scrolls to, or `''` for the top of the page. */
	anchor: string;
	/** The page title. */
	page: string;
	/** The section heading; the page title for the text before the first heading. */
	heading: string;
	/** The section's plain text. */
	text: string;
	/** The title of the sidebar section the page is in. */
	section: string;
	/** The label of the page's badge, such as `Experimental`, when it has one. */
	badge?: string;
};

/** A record a search matched, in rank order, with the start of its text. */
export type SearchHit = Omit<SearchRecord, 'text'> & {
	/** The start of the record's text, at most {@link SEARCH_SNIPPET_LENGTH} characters, cut at a word. */
	snippet: string;
	score: number;
};

/** A loaded index. */
export type SearchIndex = {
	/** The records that match `query`, best first. A query with no term to search for matches nothing. */
	search(query: string): SearchHit[];
};

/**
 * A search engine the kit can write an index for and load it back.
 *
 * @remarks
 * `write` runs at build, in the Generated File that serves the index. `load` runs where the index is searched: in the
 * browser, in `DocsSearch`, which loads the index on the palette's first search, and on a server that answers
 * search requests from the same index. Both use the same options, so a query ranks the same everywhere.
 */
export type SearchProvider = {
	/** Written into the index, so `load` refuses an index another provider wrote. */
	readonly name: string;
	/** The index file's content for `records`. */
	write(records: readonly SearchRecord[]): string;
	/**
	 * Loads an index `write` returned.
	 *
	 * @throws When `content` was written by another provider or another index version.
	 */
	load(content: string): SearchIndex;
};

/** The longest snippet a hit carries. */
export const SEARCH_SNIPPET_LENGTH = 100;

/** The link a hit opens: its page, and its heading as the fragment when it has one. */
export function searchHitHref(hit: Pick<SearchHit, 'url' | 'anchor'>): string {
	return hit.anchor ? `${hit.url}#${hit.anchor}` : hit.url;
}

/** The start of `text`, at most {@link SEARCH_SNIPPET_LENGTH} characters, cut at the last whole word, with `…` when cut. */
export function searchSnippet(text: string): string {
	const flat = text.replace(/\s+/gu, ' ').trim();
	if (flat.length <= SEARCH_SNIPPET_LENGTH) return flat;
	const cut = flat.slice(0, SEARCH_SNIPPET_LENGTH - 1);
	const lastSpace = cut.lastIndexOf(' ');
	return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
