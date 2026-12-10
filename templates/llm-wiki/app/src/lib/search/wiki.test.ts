import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { toPaletteItems } from '@ecopages/docs-kit/search';
import { miniSearchProvider } from '@ecopages/docs-kit/search/minisearch';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { invalidateWikiSearchCache, searchWiki, writeWikiSearchIndex } from './wiki';

let contentRoot: string;

async function writePage(slug: string, title: string, summary: string, body: string): Promise<void> {
	const file = path.join(contentRoot, `${slug}.mdx`);
	await mkdir(path.dirname(file), { recursive: true });
	await writeFile(
		file,
		`---\ntitle: "${title}"\ncategory: "${slug.split('/')[0]}"\nsummary: "${summary}"\nupdated: "2026-12-10"\n---\n\n${body}\n`,
	);
}

beforeAll(async () => {
	contentRoot = await mkdtemp(path.join(tmpdir(), 'llm-wiki-search-'));
	await writePage(
		'concept/search-configuration',
		'Search configuration',
		'how the wiki search index is built',
		'# Search configuration\n\nThe **search index** is written at build and loaded by the palette.',
	);
	await writePage(
		'app/demo',
		'Demo',
		'example page',
		'# Demo\n\nA page about the bundled app and its configuration.',
	);
	await writePage('recipe/deploy', 'Deploy', 'ship the wiki', '# Deploy\n\nBuild the site and upload `dist/client`.');
	invalidateWikiSearchCache();
});

afterAll(async () => {
	invalidateWikiSearchCache();
	await rm(contentRoot, { recursive: true, force: true });
});

test('ranks a query the same in the palette and through /api/search, and a typo still finds the page', async () => {
	const index = miniSearchProvider.load(await writeWikiSearchIndex(contentRoot));
	const [first] = toPaletteItems(index.search('serch config'), 'section');
	const api = await searchWiki('serch config', { contentRoot });

	expect(api.results[0]).toMatchObject({
		title: 'Search configuration',
		category: 'Concept',
		url: '/wiki/concept/search-configuration',
	});
	expect(first).toMatchObject({ group: 'Concept', label: 'Search configuration', href: api.results[0]!.url });
});

test('pages /api/search results and indexes the page text without its Markdown', async () => {
	const firstPage = await searchWiki('page', { contentRoot, limit: 1 });
	const [deploy] = (await searchWiki('upload', { contentRoot })).results;

	expect(firstPage).toMatchObject({ page: 1, pageSize: 1, totalPages: firstPage.total });
	expect(firstPage.results).toHaveLength(1);
	expect(deploy?.snippet).toBe('ship the wiki Deploy Build the site and upload dist/client.');
});
