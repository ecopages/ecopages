import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { toPaletteItems } from '@ecopages/docs-kit/search';
import { miniSearchProvider } from '@ecopages/docs-kit/search/minisearch';
import type { EcoPagesAppConfig } from '@ecopages/core';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import searchIndexFile from '@/pages/search-index.json.file';
import { invalidateWikiSearchCache, searchWiki } from './wiki';

let appRoot: string;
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
	appRoot = await mkdtemp(path.join(tmpdir(), 'llm-wiki-search-'));
	contentRoot = path.join(appRoot, 'src/content/wiki');
	vi.spyOn(process, 'cwd').mockReturnValue(appRoot);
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
	vi.restoreAllMocks();
	await rm(appRoot, { recursive: true, force: true });
});

test('ranks a typo the same in the served index and through /api/search', async () => {
	const served = await searchIndexFile.content({ params: {}, appConfig: {} as EcoPagesAppConfig });
	const index = miniSearchProvider.load(String(served));
	const [first] = toPaletteItems(index.search('serch config'), 'section');
	const api = await searchWiki('serch config');

	expect(index.search('serch')[0]?.url).toBe('/wiki/concept/search-configuration/');

	expect(api.results[0]).toMatchObject({
		title: 'Search configuration',
		category: 'Concept',
		url: '/wiki/concept/search-configuration/',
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

test('answers from the edited wiki once the search cache is invalidated', async () => {
	expect((await searchWiki('glossary', { contentRoot })).total).toBe(0);

	await writePage('concept/glossary', 'Glossary', 'terms of the wiki', '# Glossary\n\nEvery term in one place.');
	invalidateWikiSearchCache();

	expect((await searchWiki('glossary', { contentRoot })).results[0]?.url).toBe('/wiki/concept/glossary/');
});

test('reads the wiki again after a failed load, without an invalidation', async () => {
	const brokenRoot = path.join(appRoot, 'broken');
	const file = path.join(brokenRoot, 'concept/half-written.mdx');
	await mkdir(path.dirname(file), { recursive: true });
	await writeFile(file, '---\ntitle: "Half written"\n---\n\nThe vault is mid-ingest.\n');

	await expect(searchWiki('ingest', { contentRoot: brokenRoot })).rejects.toThrow();

	await writeFile(
		file,
		'---\ntitle: "Half written"\ncategory: "concept"\nsummary: "now complete"\nupdated: "2026-12-10"\n---\n\nThe vault is mid-ingest.\n',
	);

	expect((await searchWiki('ingest', { contentRoot: brokenRoot })).total).toBe(1);
});
