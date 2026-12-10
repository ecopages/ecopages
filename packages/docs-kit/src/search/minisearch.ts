import MiniSearch, { type Options, type SearchResult } from 'minisearch';
import { searchSnippet, type SearchHit, type SearchIndex, type SearchProvider, type SearchRecord } from './types.ts';

/** Bumped when the stored fields or the options change, so an index written before is refused, not misread. */
const INDEX_VERSION = 1;

const PROVIDER_NAME = 'minisearch';

/**
 * English words too common to rank by.
 *
 * @remarks
 * Combined with `OR`, a natural-language query such as "how do I put my site on a static host" otherwise matches
 * almost every section on its stopwords alone.
 */
const STOPWORDS = new Set(
	'a an and are as at be but by can do for from how i in into is it my of on or so that the this to use with without while what when where which who why you your'.split(
		' ',
	),
);

type StoredRecord = Omit<SearchRecord, 'text'> & { snippet: string };

type IndexedRecord = SearchRecord & { snippet: string };

type IndexFile = { version: number; provider: string; index: ReturnType<MiniSearch['toJSON']> };

/**
 * The options both `write` and `load` use, so the browser, a server and the build tokenise and rank alike.
 *
 * @remarks
 * Tuned on the Ecopages docs (58 pages, 24 queries): stopwords dropped, terms combined with `OR`, prefix matching for
 * terms longer than 2 characters, fuzzy matching (0.2) for terms longer than 4, and a match in the page title counted
 * 3 times and in a heading twice. A shorter term is matched exactly, since prefix and fuzzy matches of one or two
 * letters match most of the index.
 */
const OPTIONS: Options<IndexedRecord> = {
	idField: 'id',
	fields: ['page', 'heading', 'text'],
	storeFields: ['url', 'anchor', 'page', 'heading', 'section', 'snippet'],
	processTerm: (term) => {
		const lower = term.toLowerCase();
		return STOPWORDS.has(lower) ? null : lower;
	},
	searchOptions: {
		boost: { page: 3, heading: 2 },
		prefix: (term) => term.length > 2,
		fuzzy: (term) => (term.length > 4 ? 0.2 : false),
		combineWith: 'OR',
	},
};

function toHit(result: SearchResult): SearchHit {
	const stored = result as SearchResult & StoredRecord;
	return {
		id: String(stored.id),
		url: stored.url,
		anchor: stored.anchor,
		page: stored.page,
		heading: stored.heading,
		section: stored.section,
		snippet: stored.snippet,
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
 * The index stores each record's link fields and a snippet, not its text, which only the index's terms keep.
 */
export const miniSearchProvider: SearchProvider = {
	name: PROVIDER_NAME,
	write(records) {
		const index = new MiniSearch<IndexedRecord>(OPTIONS);
		index.addAll(records.map((record) => ({ ...record, snippet: searchSnippet(record.text) })));
		return JSON.stringify({
			version: INDEX_VERSION,
			provider: PROVIDER_NAME,
			index: index.toJSON(),
		} satisfies IndexFile);
	},
	load(content) {
		const file: unknown = JSON.parse(content);
		if (!isIndexFile(file) || file.provider !== PROVIDER_NAME || file.version !== INDEX_VERSION) {
			throw new Error(
				`[@ecopages/docs-kit] The search index was not written by the ${PROVIDER_NAME} provider, index version ${INDEX_VERSION}. Rebuild the site.`,
			);
		}
		const index = MiniSearch.loadJS<IndexedRecord>(file.index, OPTIONS);
		return {
			search: (query) => index.search(query).map(toHit),
		} satisfies SearchIndex;
	},
};
