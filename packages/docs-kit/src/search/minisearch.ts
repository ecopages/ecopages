import MiniSearch, { type Options, type SearchResult } from 'minisearch';
import { compactIndex, expandIndex, type CompactIndex } from './compact-index.ts';
import { searchSnippet, type SearchHit, type SearchIndex, type SearchProvider, type SearchRecord } from './types.ts';

/** Bumped when the stored fields, the options or the file layout change, so an older index is refused, not misread. */
const INDEX_VERSION = 4;

const PROVIDER_NAME = 'minisearch';

/**
 * English function words too common to rank by.
 *
 * @remarks
 * Combined with `OR`, a natural-language query such as "how do I put my site on a static host" otherwise matches
 * almost every section on its stopwords alone, and each one costs the index a posting per section. `s` is what is left
 * of a possessive once the apostrophe splits it.
 */
const STOPWORDS = new Set(
	'a an and any are as at be been but by can did do does for from has have how i if in into is it its my no not of on or s so such that the their them they this to use was were what when where which while who why with without you your'.split(
		' ',
	),
);

/** Splits on anything but letters, marks and digits, so `<Page>`, `revalidate=120` and a tab-indented line yield words. */
function tokenize(text: string): string[] {
	return text.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
}

/**
 * Folds a plural into its singular (Harman's S-stemmer): `-ies` to `-y`, `-es` to `-e` and `-s` dropped, leaving
 * `-ss`, `-us` and words of 3 letters or fewer alone.
 *
 * @remarks
 * Applied to the index and the query alike, so `websocket` finds the WebSockets page with an exact match instead of a
 * weaker prefix one. It is crude on purpose (`processes` becomes `processe`): it never merges unrelated words, and the
 * index shrinks by one term per plural.
 */
function stem(term: string): string {
	if (term.length <= 3) return term;
	if (term.endsWith('ies') && !/[ae]ies$/u.test(term)) return `${term.slice(0, -3)}y`;
	if (term.endsWith('es') && !/[aeo]es$/u.test(term)) return term.slice(0, -1);
	if (term.endsWith('s') && !/[su]s$/u.test(term)) return term.slice(0, -1);
	return term;
}

/** The fields each hit carries besides its id; the anchor is read back from the id. */
const STORE_FIELDS = ['url', 'page', 'heading', 'section', 'snippet', 'badge'] as const;

/**
 * @remarks
 * A record without a badge stores `undefined`, which the JSON index writes as `null`.
 */
type StoredRecord = Omit<SearchRecord, 'text' | 'anchor' | 'id' | 'badge'> & { snippet: string; badge?: string | null };

type IndexedRecord = SearchRecord & { snippet: string };

/**
 * The record at the top of a page, which holds the page description, counts 3 times; see {@link OPTIONS}.
 *
 * @remarks
 * A record id is the page slug, then `#` and the anchor for a heading section, so an id without `#` is a page top.
 */
const PAGE_TOP_BOOST = 3;

/**
 * The options both `write` and `load` use, so the browser, a server and the build tokenise and rank alike.
 *
 * @remarks
 * Tuned on the Ecopages docs with the query set in `minisearch.ranking.test.ts`: words split at any symbol, function
 * words dropped and plurals folded (see {@link stem}), terms combined with `OR`, fuzzy matching (0.2) for terms longer
 * than 4 characters, and a match in the page title counted 3 times and in a heading twice. Only the last term of a
 * query, the one still being typed, matches as a prefix, and only when longer than 2 characters: a prefix match of a
 * finished word such as `page` also scores `pageprops`, `pagepath` and every other identifier it starts. The top of a
 * page counts 3 times, so a query that describes a page finds the page before one of its sections.
 */
const OPTIONS: Options<IndexedRecord> = {
	idField: 'id',
	fields: ['page', 'heading', 'text'],
	storeFields: [...STORE_FIELDS],
	tokenize,
	processTerm: (term) => {
		const lower = term.toLowerCase();
		return STOPWORDS.has(lower) ? null : stem(lower);
	},
	searchOptions: {
		boost: { page: 3, heading: 2 },
		boostDocument: (id: string) => (id.includes('#') ? 1 : PAGE_TOP_BOOST),
		prefix: (term, index, terms) => index === terms.length - 1 && term.length > 2,
		fuzzy: (term) => (term.length > 4 ? 0.2 : false),
		combineWith: 'OR',
	},
};

type IndexFile = { version: number; provider: string; index: CompactIndex };

function toHit(result: SearchResult): SearchHit {
	const stored = result as SearchResult & StoredRecord;
	const id = String(stored.id);
	const hash = id.indexOf('#');
	return {
		id,
		url: stored.url,
		anchor: hash === -1 ? '' : id.slice(hash + 1),
		page: stored.page,
		heading: stored.heading,
		section: stored.section,
		snippet: stored.snippet,
		...(typeof stored.badge === 'string' ? { badge: stored.badge } : {}),
		score: stored.score,
	};
}

function isIndexFile(value: unknown): value is IndexFile {
	return typeof value === 'object' && value !== null && 'version' in value && 'provider' in value && 'index' in value;
}

/**
 * The default search provider: one JSON index of every record, loaded whole, searched with
 * [MiniSearch](https://lucaong.github.io/minisearch/).
 *
 * @remarks
 * The index stores each record's link fields and a snippet, not its text, which only the index's terms keep. It
 * relies on the Search record id format: the anchor is read back from the id rather than stored.
 */
export const miniSearchProvider: SearchProvider = {
	name: PROVIDER_NAME,
	write(records) {
		const index = new MiniSearch<IndexedRecord>(OPTIONS);
		index.addAll(records.map((record) => ({ ...record, snippet: searchSnippet(record.text) })));
		return JSON.stringify({
			version: INDEX_VERSION,
			provider: PROVIDER_NAME,
			index: compactIndex(index.toJSON(), STORE_FIELDS),
		} satisfies IndexFile);
	},
	load(content) {
		const file: unknown = JSON.parse(content);
		if (!isIndexFile(file) || file.provider !== PROVIDER_NAME || file.version !== INDEX_VERSION) {
			throw new Error(
				`[@ecopages/docs-kit] The search index was not written by the ${PROVIDER_NAME} provider, index version ${INDEX_VERSION}. Rebuild the site.`,
			);
		}
		const index = MiniSearch.loadJS<IndexedRecord>(expandIndex(file.index, OPTIONS.fields, STORE_FIELDS), OPTIONS);
		return {
			search: (query) => index.search(query).map(toHit),
		} satisfies SearchIndex;
	},
};
