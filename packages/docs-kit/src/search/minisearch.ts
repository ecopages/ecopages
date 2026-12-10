import MiniSearch, { type AsPlainObject, type Options, type SearchResult } from 'minisearch';
import { searchSnippet, type SearchHit, type SearchIndex, type SearchProvider, type SearchRecord } from './types.ts';

/** Bumped when the stored fields, the options or the file layout change, so an older index is refused, not misread. */
const INDEX_VERSION = 2;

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
const STORE_FIELDS = ['url', 'page', 'heading', 'section', 'snippet'] as const;

type StoredRecord = Omit<SearchRecord, 'text' | 'anchor' | 'id'> & { snippet: string };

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

/**
 * A term's matches in one field, by record: the gap from the previous record's number (from -1), or `[gap, count]`
 * when the term occurs more than once in the record. `0` when the field has none.
 */
type CompactPostings = (number | [number, number])[] | 0;

/**
 * MiniSearch's serialised index with its maps turned into arrays, about 15% smaller compressed.
 *
 * @remarks
 * MiniSearch numbers records from 0 in the order they are added and the provider never removes one, so a record's
 * number is its position in `ids`, `fieldLength` and `stored`. Postings store gaps between record numbers, which are
 * small because a page's sections are added together.
 */
type CompactIndex = {
	serializationVersion: number;
	ids: string[];
	fieldLength: number[][];
	averageFieldLength: number[];
	stored: (string | undefined)[][];
	terms: [string, ...CompactPostings[]][];
};

type IndexFile = { version: number; provider: string; index: CompactIndex };

function compactPostings(postings: Record<string, number> | undefined): CompactPostings {
	if (!postings) return 0;
	let previous = -1;
	return Object.keys(postings)
		.map(Number)
		.sort((a, b) => a - b)
		.map((record) => {
			const gap = record - previous;
			previous = record;
			const count = postings[record]!;
			return count === 1 ? gap : [gap, count];
		});
}

function expandPostings(compact: CompactPostings): Record<string, number> | undefined {
	if (compact === 0) return undefined;
	const postings: Record<string, number> = {};
	let record = -1;
	for (const entry of compact) {
		const [gap, count] = typeof entry === 'number' ? [entry, 1] : entry;
		record += gap;
		postings[record] = count;
	}
	return postings;
}

function compact(index: AsPlainObject): CompactIndex {
	const count = index.documentCount;
	if (index.nextId !== count)
		throw new Error('[@ecopages/docs-kit] The MiniSearch index numbers its records with gaps.');
	const numbers = Array.from({ length: count }, (_, record) => record);
	const fieldCount = index.averageFieldLength.length;
	return {
		serializationVersion: index.serializationVersion,
		ids: numbers.map((record) => String(index.documentIds[record])),
		fieldLength: numbers.map((record) => index.fieldLength[record]!),
		averageFieldLength: index.averageFieldLength,
		stored: numbers.map((record) => {
			const stored = index.storedFields[record] as Record<string, string | undefined>;
			return STORE_FIELDS.map((field) => stored[field]);
		}),
		terms: index.index.map(([term, fields]) => [
			term,
			...Array.from({ length: fieldCount }, (_, field) => compactPostings(fields[field])),
		]),
	};
}

function expand(index: CompactIndex): AsPlainObject {
	const byRecord = <T>(values: readonly T[]) => Object.fromEntries(values.map((value, record) => [record, value]));
	return {
		documentCount: index.ids.length,
		nextId: index.ids.length,
		documentIds: byRecord(index.ids),
		fieldIds: Object.fromEntries(OPTIONS.fields.map((field, id) => [field, id])),
		fieldLength: byRecord(index.fieldLength),
		averageFieldLength: index.averageFieldLength,
		storedFields: byRecord(
			index.stored.map((values) => Object.fromEntries(STORE_FIELDS.map((field, i) => [field, values[i]]))),
		),
		dirtCount: 0,
		index: index.terms.map(([term, ...fields]) => {
			const entries: Record<string, Record<string, number>> = {};
			fields.forEach((postings, field) => {
				const expanded = expandPostings(postings);
				if (expanded) entries[field] = expanded;
			});
			return [term, entries];
		}),
		serializationVersion: index.serializationVersion,
	};
}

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
			index: compact(index.toJSON()),
		} satisfies IndexFile);
	},
	load(content) {
		const file: unknown = JSON.parse(content);
		if (!isIndexFile(file) || file.provider !== PROVIDER_NAME || file.version !== INDEX_VERSION) {
			throw new Error(
				`[@ecopages/docs-kit] The search index was not written by the ${PROVIDER_NAME} provider, index version ${INDEX_VERSION}. Rebuild the site.`,
			);
		}
		const index = MiniSearch.loadJS<IndexedRecord>(expand(file.index), OPTIONS);
		return {
			search: (query) => index.search(query).map(toHit),
		} satisfies SearchIndex;
	},
};
