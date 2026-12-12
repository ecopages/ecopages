import { describe, expect, it } from 'vitest';
import { miniSearchProvider } from './minisearch.ts';
import { SEARCH_SNIPPET_LENGTH, searchHitHref, type SearchRecord } from './types.ts';

const record = (id: string, fields: Partial<SearchRecord>): SearchRecord => ({
	id,
	url: `/docs/${id.split('#')[0]}`,
	anchor: id.split('#')[1] ?? '',
	page: 'Page',
	heading: 'Page',
	text: '',
	section: 'Guides',
	...fields,
});

const records = [
	record('reference/deployment', { page: 'Deployment', heading: 'Deployment', text: 'Ship the site to any host.' }),
	record('reference/deployment#static-hosts', {
		page: 'Deployment',
		heading: 'Static hosts',
		text: 'Upload dist/client to Cloudflare Pages or Netlify.',
	}),
	record('server/websockets', { page: 'WebSockets', heading: 'WebSockets', text: 'Real-time messages.' }),
	record('core/config#search-configuration', {
		page: 'Configuration',
		heading: 'Search configuration',
		text: 'How the search index is written. '.repeat(20),
	}),
];

const index = miniSearchProvider.load(miniSearchProvider.write(records));

describe('miniSearchProvider', () => {
	it('finds a heading section and links to its anchor', () => {
		const [hit] = index.search('static hosts');

		expect(hit).toMatchObject({ id: 'reference/deployment#static-hosts', heading: 'Static hosts' });
		expect(searchHitHref(hit!)).toBe('/docs/reference/deployment#static-hosts');
	});

	it('finds a page through a typo in a term longer than 4 characters', () => {
		expect(index.search('deplyment')[0]?.url).toBe('/docs/reference/deployment');
		expect(index.search('serch')[0]?.id).toBe('core/config#search-configuration');
		expect(index.search('serch config')[0]?.id).toBe('core/config#search-configuration');
	});

	it('matches a prefix of a term longer than 2 characters', () => {
		expect(index.search('webso')[0]?.id).toBe('server/websockets');
	});

	it('matches only the last term of the query as a prefix, the one still being typed', () => {
		expect(index.search('ship webso').map((hit) => hit.id)).toContain('server/websockets');
		expect(index.search('webso ship').map((hit) => hit.id)).not.toContain('server/websockets');
	});

	it('matches a singular to its plural, and words joined by symbols', () => {
		const symbols = miniSearchProvider.load(
			miniSearchProvider.write([record('server/caching#headers', { text: 'Set\trevalidate=120 on <Page>.' })]),
		);

		expect(index.search('websocket')[0]).toMatchObject({ id: 'server/websockets', anchor: '' });
		expect(symbols.search('revalidate')[0]?.id).toBe('server/caching#headers');
		expect(symbols.search('set page')[0]?.id).toBe('server/caching#headers');
	});

	it('ranks the top of a page before a section that matches as well', () => {
		const tied = miniSearchProvider.load(
			miniSearchProvider.write([
				record('core/routing#islands', { page: 'Routing', heading: 'Islands', text: 'Hydrate islands.' }),
				record('core/islands', { page: 'Islands', heading: 'Routing', text: 'Hydrate islands.' }),
			]),
		);

		expect(tied.search('hydrate islands routing').map((hit) => hit.id)).toEqual([
			'core/islands',
			'core/routing#islands',
		]);
	});

	it('matches any term of the query, and nothing for a query of stopwords alone', () => {
		expect(index.search('how do I ship to netlify').map((hit) => hit.id)).toContain(
			'reference/deployment#static-hosts',
		);
		expect(index.search('how do I')).toEqual([]);
	});

	it('stores a snippet cut at a word, not the text', () => {
		const [hit] = index.search('search configuration');

		expect(hit).not.toHaveProperty('text');
		expect(hit!.snippet.length).toBeLessThanOrEqual(SEARCH_SNIPPET_LENGTH);
		expect(hit!.snippet).toMatch(/\S…$/u);
		expect(records[3]!.text.startsWith(hit!.snippet.slice(0, -1))).toBe(true);
	});

	it("keeps a page's badge label on its hits, and none on a page without one", () => {
		const badged = miniSearchProvider.load(
			miniSearchProvider.write([
				record('guides/forms', {
					page: 'Forms',
					heading: 'Forms',
					text: 'Build forms.',
					badge: 'Experimental',
				}),
				record('guides/tables', { page: 'Tables', heading: 'Tables', text: 'Build tables.' }),
			]),
		);

		expect(badged.search('forms')[0]).toMatchObject({ id: 'guides/forms', badge: 'Experimental' });
		expect(badged.search('tables')[0]).not.toHaveProperty('badge');
	});

	it('refuses an index another provider or index version wrote', () => {
		const written = JSON.parse(miniSearchProvider.write(records)) as { version: number };

		expect(() => miniSearchProvider.load(JSON.stringify({ ...written, provider: 'pagefind' }))).toThrow(
			'not written by the minisearch provider',
		);
		expect(() => miniSearchProvider.load(JSON.stringify({ ...written, version: written.version + 1 }))).toThrow(
			'Rebuild the site',
		);
	});
});
