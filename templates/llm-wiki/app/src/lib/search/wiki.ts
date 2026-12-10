import { withBasePath } from '@ecopages/core';
import { miniSearchProvider } from '@ecopages/docs-kit/search/minisearch';
import type { SearchIndex, SearchRecord } from '@ecopages/docs-kit/search';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { SKIP, visit } from 'unist-util-visit';
import { categoryFromSlug, formatCategoryTitle, WIKI_ROOT } from '@/content/wiki';
import { getWikiScanner, invalidateWikiCollectionCache, resolveWikiContentRoot } from '@/lib/wiki/collection';

export type WikiSearchOptions = {
	page?: number;
	limit?: number;
	/** Absolute path to `src/content/wiki`. Defaults to `$cwd/src/content/wiki`. */
	contentRoot?: string;
};

export type WikiSearchResult = {
	id: string;
	title: string;
	category: string;
	url: string;
	snippet: string;
	score: number;
};

export type WikiSearchResponse = {
	query: string;
	page: number;
	pageSize: number;
	total: number;
	totalPages: number;
	results: WikiSearchResult[];
};

/** The loaded index of one content root; `/api/search` reloads it when the root changes or the wiki is invalidated. */
let cached: { contentRoot: string; index: Promise<SearchIndex> } | undefined;

function stripFrontmatter(raw: string): string {
	if (!raw.startsWith('---')) {
		return raw;
	}
	const end = raw.indexOf('\n---', 3);
	if (end === -1) {
		return raw;
	}
	return raw.slice(end + 4).trim();
}

/** The text blocks of a Markdown body, one per line, so the words of two blocks never run together. */
function markdownText(markdown: string): string {
	const blocks: string[] = [];
	visit(fromMarkdown(markdown), (node) => {
		if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'code' || node.type === 'tableCell') {
			blocks.push(toString(node, { includeHtml: false }));
			return SKIP;
		}
	});
	return blocks.join('\n');
}

/**
 * One Search record per wiki page, its summary and its body as plain text.
 *
 * @remarks
 * Wiki pages render their headings without ids, so a record links to its page, not to a section. `url` carries the
 * app's base path, so call this while a request or a Generated File is handled.
 */
async function wikiSearchRecords(contentRoot = resolveWikiContentRoot()): Promise<SearchRecord[]> {
	const scanner = getWikiScanner(contentRoot);
	const manifest = await scanner.getManifest();
	return Promise.all(
		manifest.map(async (entry) => {
			const body = markdownText(stripFrontmatter(await scanner.getRawContent(entry.slug)));
			return {
				id: entry.slug,
				url: withBasePath(`${WIKI_ROOT}/${entry.slug}`),
				anchor: '',
				page: entry.title,
				heading: entry.title,
				text: [entry.summary, body].filter(Boolean).join('\n\n'),
				section: formatCategoryTitle(categoryFromSlug(entry.slug)),
			};
		}),
	);
}

/**
 * The search index of the wiki, as `src/pages/search-index.json.file.ts` serves it to the browser.
 *
 * @remarks
 * `/api/search` loads this same content with the same provider, so a query ranks the same in the palette and for an
 * agent.
 */
export async function writeWikiSearchIndex(contentRoot?: string): Promise<string> {
	return miniSearchProvider.write(await wikiSearchRecords(contentRoot));
}

/** Clears the cached index so the next search picks up wiki changes. */
export function invalidateWikiSearchCache(): void {
	cached = undefined;
	invalidateWikiCollectionCache();
}

/**
 * @remarks
 * A failed load is not kept, so the next search reads the wiki again, as after a vault edit lands mid-ingest.
 */
function loadWikiSearchIndex(contentRoot: string): Promise<SearchIndex> {
	if (cached?.contentRoot === contentRoot) return cached.index;
	const entry = {
		contentRoot,
		index: writeWikiSearchIndex(contentRoot).then((content) => miniSearchProvider.load(content)),
	};
	cached = entry;
	entry.index.catch(() => {
		if (cached === entry) cached = undefined;
	});
	return entry.index;
}

/** Searches the wiki for `/api/search`, a page of results at a time, ranked as the browser palette ranks them. */
export async function searchWiki(query: string, options: WikiSearchOptions = {}): Promise<WikiSearchResponse> {
	const hits = (await loadWikiSearchIndex(resolveWikiContentRoot(options.contentRoot))).search(query);

	const limit = options.limit ?? 10;
	const total = hits.length;
	const totalPages = Math.ceil(total / limit);
	const page = total === 0 ? 1 : Math.min(Math.max(1, options.page ?? 1), totalPages);
	const results = hits.slice((page - 1) * limit, page * limit).map((hit) => ({
		id: hit.id,
		title: hit.page,
		category: hit.section,
		url: hit.url,
		snippet: hit.snippet,
		score: hit.score,
	}));
	return { query, page, pageSize: limit, total, totalPages, results };
}
