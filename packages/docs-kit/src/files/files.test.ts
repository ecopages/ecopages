import type { EcoPagesAppConfig } from '@ecopages/core';
import { CONTENT_PROCESSOR_NAME } from '@ecopages/content-processor';
import { path } from '@ecopages/file-system/path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluggableList } from 'unified';
import { z } from 'zod';
import { withDocs } from '../app/index.ts';
import { defineDocs } from '../config/define-docs.ts';
import type { DefineDocsOptions } from '../config/options.ts';
import { miniSearchProvider } from '../search/minisearch.ts';
import type { SearchProvider, SearchRecord } from '../search/types.ts';
import { collectionSearchIndexFile, llmsTxtFile, markdownTwinFile, searchIndexFile } from './index.ts';

const base = {
	site: { title: 'Example', description: 'An example product.' },
	collection: { contentDir: 'content/docs', schema: z.object({ title: z.string() }) },
	sections: { guides: { title: 'Guides' }, reference: { title: 'Reference' } },
} satisfies DefineDocsOptions;

const entries = [
	{ slug: 'reference/cli', segments: ['reference', 'cli'], title: 'CLI' },
	{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
	{ slug: 'guides/hidden', segments: ['guides', 'hidden'], title: 'Hidden', llms: false },
	{ slug: 'extras/faq', segments: ['extras', 'faq'], title: 'FAQ' },
];

const srcDir = mkdtempSync(path.join(tmpdir(), 'docs-kit-'));
writeFileSync(path.join(srcDir, 'llms-preamble.md'), '## When to use this\n\n- Always.\n');
afterAll(() => rmSync(srcDir, { recursive: true, force: true }));

/** A content processor whose source names the collection and slug it was read for, as `readContentEntrySource` reads it. */
const contentProcessor = {
	name: CONTENT_PROCESSOR_NAME,
	[Symbol.for('ecopages.content-processor')]: true,
	readEntrySource: async (collection: string, slug: string) => ({
		filePath: `/content/${slug}.mdx`,
		source: `---\ntitle: Intro\n---\n\nimport { Thing } from './thing';\n\n## From ${collection}/${slug}\n\n<Thing>Hello **there**.</Thing>\n`,
	}),
};

beforeEach(() => vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://docs.example.test/'));
afterEach(() => vi.unstubAllEnvs());

const appConfig = {
	absolutePaths: { srcDir },
	basePath: '',
	processors: new Map([[CONTENT_PROCESSOR_NAME, contentProcessor]]),
} as unknown as EcoPagesAppConfig;

describe('llmsTxtFile', () => {
	it('writes llms.txt under the site title and description, in sidebar order, linking twins on the app baseUrl, each section without a landing page led by its generated one', async () => {
		const docs = defineDocs({
			...base,
			features: {
				llmsTxt: {
					preambleFile: 'llms-preamble.md',
					extraSections: [{ title: 'More', links: [{ title: 'Changelog', path: '/changelog' }] }],
				},
			},
		});

		expect(await llmsTxtFile(docs, entries).content({ params: {}, appConfig })).toBe(
			[
				'# Example',
				'',
				'> An example product.',
				'',
				'## When to use this',
				'',
				'- Always.',
				'',
				'## Guides',
				'',
				'- [Guides](https://docs.example.test/docs/guides.md)',
				'- [Intro](https://docs.example.test/docs/guides/intro.md)',
				'',
				'## Reference',
				'',
				'- [Reference](https://docs.example.test/docs/reference.md)',
				'- [CLI](https://docs.example.test/docs/reference/cli.md)',
				'',
				'## extras',
				'',
				'- [extras](https://docs.example.test/docs/extras.md)',
				'- [FAQ](https://docs.example.test/docs/extras/faq.md)',
				'',
				'## More',
				'',
				'- [Changelog](https://docs.example.test/changelog)',
				'',
			].join('\n'),
		);
	});

	it('lists an undeclared section named like an Object property', async () => {
		const docs = defineDocs(base);
		const constructorEntry = { slug: 'constructor/intro', segments: ['constructor', 'intro'], title: 'Ctor' };

		expect(await llmsTxtFile(docs, [constructorEntry]).content({ params: {}, appConfig })).toContain(
			'## constructor\n\n- [constructor](https://docs.example.test/docs/constructor.md)\n- [Ctor](https://docs.example.test/docs/constructor/intro.md)\n',
		);
	});

	it('lists a section landing page first in its section, linking its twin', async () => {
		const docs = defineDocs(base);
		const landing = { slug: 'guides/index', segments: ['guides', 'index'], title: 'Guides overview' };
		const text = String(await llmsTxtFile(docs, [entries[1]!, landing]).content({ params: {}, appConfig }));

		expect(text).toContain(
			'## Guides\n\n- [Guides overview](https://docs.example.test/docs/guides.md)\n- [Intro](https://docs.example.test/docs/guides/intro.md)\n',
		);
	});

	it('lists nested group pages in sidebar order with clean parent twin URLs', async () => {
		const docs = defineDocs(base);
		const nested = [
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
			{
				slug: 'guides/react/server-components',
				segments: ['guides', 'react', 'server-components'],
				title: 'Server components',
			},
			{ slug: 'guides/react/index', segments: ['guides', 'react', 'index'], title: 'React' },
			{ slug: 'guides/solid', segments: ['guides', 'solid'], title: 'Solid' },
		];
		const text = String(await llmsTxtFile(docs, nested).content({ params: {}, appConfig }));

		expect(text).toContain(
			[
				'## Guides',
				'',
				'- [Guides](https://docs.example.test/docs/guides.md)',
				'- [Intro](https://docs.example.test/docs/guides/intro.md)',
				'- [React](https://docs.example.test/docs/guides/react.md)',
				'- [Server components](https://docs.example.test/docs/guides/react/server-components.md)',
				'- [Solid](https://docs.example.test/docs/guides/solid.md)',
			].join('\n'),
		);

		const hiddenParent = [
			{ slug: 'guides/react/index', segments: ['guides', 'react', 'index'], title: 'React', llms: false },
			{
				slug: 'guides/react/server-components',
				segments: ['guides', 'react', 'server-components'],
				title: 'Server components',
			},
		];
		const hiddenParentText = String(await llmsTxtFile(docs, hiddenParent).content({ params: {}, appConfig }));
		expect(hiddenParentText).toContain(
			'- [Server components](https://docs.example.test/docs/guides/react/server-components.md)',
		);
		expect(hiddenParentText).not.toContain('/docs/guides/react.md');
	});

	it("adds a page's badge label to its link text", async () => {
		const docs = defineDocs({ ...base, badges: { beta: { label: 'Beta' } } });
		const badged = [
			{ ...entries[1]!, badge: 'beta' },
			{ ...entries[0]!, badge: 'deprecated' },
		];
		const text = String(await llmsTxtFile(docs, badged).content({ params: {}, appConfig }));

		expect(text).toContain('- [Intro (Beta)](https://docs.example.test/docs/guides/intro.md)');
		expect(text).toContain('- [CLI (Deprecated)](https://docs.example.test/docs/reference/cli.md)');
	});

	it('links HTML pages when the site has no twins', async () => {
		const docs = defineDocs({ ...base, features: { markdownTwin: false } });

		expect(await llmsTxtFile(docs, entries).content({ params: {}, appConfig })).toContain(
			'- [Intro](https://docs.example.test/docs/guides/intro/)\n',
		);
	});

	it('reads the preamble file each time llms.txt is generated, and names a missing one', async () => {
		const file = path.join(srcDir, 'edited-preamble.md');
		writeFileSync(file, 'First.\n');
		const docs = defineDocs({ ...base, features: { llmsTxt: { preambleFile: 'edited-preamble.md' } } });
		const llms = llmsTxtFile(docs, entries);

		expect(await llms.content({ params: {}, appConfig })).toContain('\nFirst.\n');
		writeFileSync(file, 'Second.\n');
		expect(await llms.content({ params: {}, appConfig })).toContain('\nSecond.\n');
		rmSync(file);
		await expect(llms.content({ params: {}, appConfig })).rejects.toThrow(`${file} does not exist`);
	});

	it('fails naming the mismatch when the route file exists but llmsTxt is off', () => {
		expect(() => llmsTxtFile(defineDocs({ ...base, features: { llmsTxt: false } }), entries)).toThrow(
			'A route file exports llmsTxtFile(), but features.llmsTxt is off in defineDocs()',
		);
	});
});

describe('markdownTwinFile', () => {
	it('lists the twin of a section landing page at /docs/<section>.md', async () => {
		const docs = defineDocs(base);
		const landing = { slug: 'guides/index', segments: ['guides', 'index'], title: 'Guides overview' };

		expect(await markdownTwinFile(docs, [landing]).paths!({} as never)).toEqual([{ params: { slug: ['guides'] } }]);
	});

	it('serves a nested group parent twin at /docs/<section>/<group>.md, child twin underneath, and lists them in generated section index twins', async () => {
		const docs = defineDocs(base);
		const nested = [
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro', description: 'Start here.' },
			{
				slug: 'guides/react/server-components',
				segments: ['guides', 'react', 'server-components'],
				title: 'Server components',
				description: 'Render on the server.',
			},
			{
				slug: 'guides/react/index',
				segments: ['guides', 'react', 'index'],
				title: 'React',
				description: 'React integration.',
			},
		];
		const twin = markdownTwinFile(docs, nested);

		expect(await twin.paths?.({ appConfig, runtimeOrigin: 'http://localhost' })).toEqual([
			{ params: { slug: ['guides', 'intro'] } },
			{ params: { slug: ['guides', 'react', 'server-components'] } },
			{ params: { slug: ['guides', 'react'] } },
			{ params: { slug: ['guides'] } },
		]);
		expect(await twin.content({ params: { slug: ['guides', 'react'] }, appConfig })).toContain(
			'## From docs/guides/react/index',
		);
		expect(await twin.content({ params: { slug: ['guides', 'react', 'server-components'] }, appConfig })).toContain(
			'## From docs/guides/react/server-components',
		);
		expect(await twin.content({ params: { slug: ['guides'] }, appConfig })).toBe(
			[
				'# Guides',
				'',
				'- [Intro](https://docs.example.test/docs/guides/intro.md): Start here.',
				'- [React](https://docs.example.test/docs/guides/react.md): React integration.',
				'  - [Server components](https://docs.example.test/docs/guides/react/server-components.md): Render on the server.',
				'',
			].join('\n'),
		);
	});

	it('lists a twin for each page without llms: false, and for each generated section landing page', async () => {
		const docs = defineDocs(base);

		expect(await markdownTwinFile(docs, entries).paths?.({ appConfig, runtimeOrigin: 'http://localhost' })).toEqual(
			[
				{ params: { slug: ['reference', 'cli'] } },
				{ params: { slug: ['guides', 'intro'] } },
				{ params: { slug: ['extras', 'faq'] } },
				{ params: { slug: ['guides'] } },
				{ params: { slug: ['reference'] } },
				{ params: { slug: ['extras'] } },
			],
		);
	});

	it('serves a section without a landing page its generated twin, listing its pages, and the authored twin when it has one', async () => {
		const docs = defineDocs({ ...base, badges: { beta: { label: 'Beta', tone: 'info' } } });
		const described = [
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro', description: 'Start here.' },
			{ slug: 'guides/hidden', segments: ['guides', 'hidden'], title: 'Hidden', llms: false, badge: 'beta' },
			{ slug: 'reference/index', segments: ['reference', 'index'], title: 'Reference home' },
			{ slug: 'reference/cli', segments: ['reference', 'cli'], title: 'CLI' },
		];
		const twin = markdownTwinFile(docs, described);

		expect(await twin.content({ params: { slug: ['guides'] }, appConfig })).toBe(
			[
				'# Guides',
				'',
				'- [Intro](https://docs.example.test/docs/guides/intro.md): Start here.',
				'- [Hidden (Beta)](https://docs.example.test/docs/guides/hidden/)',
				'',
			].join('\n'),
		);
		expect(
			(await twin.paths?.({ appConfig, runtimeOrigin: 'http://localhost' }))?.filter(
				({ params }) => params.slug?.length === 1,
			),
		).toEqual([{ params: { slug: ['reference'] } }, { params: { slug: ['guides'] } }]);
		expect(await twin.content({ params: { slug: ['reference'] }, appConfig })).toContain(
			'## From docs/reference/index',
		);
	});

	it('lists no path when markdownTwin is off', async () => {
		expect(
			await markdownTwinFile(defineDocs({ ...base, features: { markdownTwin: false } }), entries).paths?.({
				appConfig,
				runtimeOrigin: 'http://localhost',
			}),
		).toEqual([]);
	});

	it('serves the page read into Markdown through the content processor, and 404 for a page without a twin', async () => {
		const docs = defineDocs({
			...base,
			collection: { ...base.collection, name: 'handbook' },
		});
		const twin = markdownTwinFile(docs, entries);

		const markdown = await twin.content({ params: { slug: ['guides', 'intro'] }, appConfig });
		expect(markdown).toContain('## From handbook/guides/intro');
		expect(markdown).toContain('Hello **there**.');
		expect(markdown).not.toContain('import ');
		await expect(twin.content({ params: { slug: ['guides', 'hidden'] }, appConfig })).rejects.toMatchObject({
			status: 404,
		});
	});

	const headingsAs =
		(text: string) => () => (tree: { children: { type: string; children?: { value?: string }[] }[] }) => {
			for (const node of tree.children) {
				if (node.type === 'heading' && node.children?.[0]) node.children[0].value = text;
			}
		};

	/** The app config of a site that gave `withDocs()` these content plugins, with the content processor of the tests. */
	function siteConfig(docs: ReturnType<typeof defineDocs>, remarkPlugins: PluggableList): EcoPagesAppConfig {
		const processors = withDocs(docs, {}, { mdx: { remarkPlugins } }).processors ?? [];
		return {
			...appConfig,
			processors: new Map<string, unknown>([
				...processors.map((processor) => [processor.name, processor] as const),
				[CONTENT_PROCESSOR_NAME, contentProcessor],
			]),
		} as unknown as EcoPagesAppConfig;
	}

	it('runs the content plugins given to withDocs() in the twin and in every search index', async () => {
		const docs = defineDocs(base);
		const site = { params: { slug: ['guides', 'intro'] }, appConfig: siteConfig(docs, [headingsAs('Rewritten')]) };
		const [entry] = entries.filter(({ slug }) => slug === 'guides/intro');

		expect(await markdownTwinFile(docs, entries).content(site)).toContain('## Rewritten');
		expect(await searchIndexFile(docs, [entry!]).content(site)).toContain('Rewritten');
		expect(
			await collectionSearchIndexFile(docs, {
				name: 'dev',
				pages: [{ entry: entry!, path: '/dev/intro', section: 'Dev' }],
			}).content(site),
		).toContain('Rewritten');
	});

	it('runs the content plugins given to the route file in place of the ones given to withDocs()', async () => {
		const docs = defineDocs(base);
		const twin = markdownTwinFile(docs, entries, { remarkPlugins: [headingsAs('Own')] });

		expect(
			await twin.content({
				params: { slug: ['guides', 'intro'] },
				appConfig: siteConfig(docs, [headingsAs('Rewritten')]),
			}),
		).toContain('## Own');
	});

	it('links as the page renders them: under the app basePath, with Page links spelled', async () => {
		const linkingConfig = {
			...appConfig,
			basePath: '/handbook',
			processors: new Map([
				[
					CONTENT_PROCESSOR_NAME,
					{
						...contentProcessor,
						readEntrySource: async () => ({
							filePath: '/content/guides/intro.mdx',
							source: 'See [llms.txt](/llms.txt), [start](/docs/start), [served](/handbook/x), [site](https://example.com/) and [top](#top).\n',
						}),
					},
				],
			]),
		} as unknown as EcoPagesAppConfig;

		const markdown = await markdownTwinFile(defineDocs(base), entries).content({
			params: { slug: ['guides', 'intro'] },
			appConfig: linkingConfig,
		});

		expect(markdown).toContain('[llms.txt](/handbook/llms.txt)');
		expect(markdown).toContain('[start](/handbook/docs/start/)');
		expect(markdown).toContain('[served](/handbook/x/)');
		expect(markdown).toContain('[site](https://example.com/)');
		expect(markdown).toContain('[top](#top)');
	});
});

describe('searchIndexFile', () => {
	const docs = defineDocs({ ...base, collection: { ...base.collection, name: 'handbook' } });
	const searchEntries = [
		...entries,
		{ slug: 'guides/unlisted', segments: ['guides', 'unlisted'], title: 'Unlisted', search: false },
	];

	async function search(query: string) {
		const content = await searchIndexFile(docs, searchEntries).content({ params: {}, appConfig });
		return miniSearchProvider.load(String(content)).search(query);
	}

	it('indexes each heading section of a page read through the content processor, linking to its heading id', async () => {
		const hits = await search('From handbook/guides/intro');

		expect(hits[0]).toMatchObject({
			id: 'guides/intro#from-handbookguidesintro',
			url: '/docs/guides/intro/',
			anchor: 'from-handbookguidesintro',
			page: 'Intro',
			heading: 'From handbook/guides/intro',
			section: 'Guides',
			snippet: expect.stringMatching(/^Hello there/u),
		});
	});

	it('indexes the generated landing page of a section without one by the section title, with no text of its own', async () => {
		const write = vi.fn((records: readonly SearchRecord[]) => `${records.length} records`);
		const provider: SearchProvider = { name: 'counting', write, load: () => ({ search: () => [] }) };

		await searchIndexFile(docs, searchEntries, { provider }).content({ params: {}, appConfig });

		expect(write.mock.calls[0]![0].filter((record) => record.url === '/docs/guides/')).toEqual([
			{
				id: 'guides/index',
				url: '/docs/guides/',
				anchor: '',
				page: 'Guides',
				heading: 'Guides',
				text: '',
				section: 'Guides',
			},
		]);
	});

	it('indexes a page with llms: false, and leaves out a page with search: false', async () => {
		const pages = new Set((await search('hello')).map((hit) => hit.url));

		expect(pages).toContain('/docs/guides/hidden/');
		expect(pages).toContain('/docs/extras/faq/');
		expect(pages).not.toContain('/docs/guides/unlisted/');
	});

	it('indexes nested group parent and child pages at their clean URLs under the section title', async () => {
		const nested = [
			{ slug: 'guides/react/index', segments: ['guides', 'react', 'index'], title: 'React' },
			{
				slug: 'guides/react/server-components',
				segments: ['guides', 'react', 'server-components'],
				title: 'Server components',
			},
		];
		const write = vi.fn((records: readonly SearchRecord[]) => JSON.stringify(records));
		const provider: SearchProvider = { name: 'recording', write, load: () => ({ search: () => [] }) };

		await searchIndexFile(docs, nested, { provider }).content({ params: {}, appConfig });

		const urlsAndSections = write.mock.calls[0]![0].map(({ url, section }) => ({ url, section }));
		expect(urlsAndSections).toContainEqual({ url: '/docs/guides/react/', section: 'Guides' });
		expect(urlsAndSections).toContainEqual({ url: '/docs/guides/react/server-components/', section: 'Guides' });
	});

	it('fails naming the mismatch when the route file exists but search is off', () => {
		expect(() => searchIndexFile(defineDocs({ ...base, features: { search: false } }), entries)).toThrow(
			'A route file exports searchIndexFile(), but features.search is off in defineDocs()',
		);
	});

	it('serves what the given Search provider writes from the records of the searchable pages', async () => {
		const write = vi.fn((records: readonly SearchRecord[]) => `${records.length} records`);
		const provider: SearchProvider = { name: 'counting', write, load: () => ({ search: () => [] }) };

		const content = await searchIndexFile(docs, searchEntries, { provider }).content({ params: {}, appConfig });

		const urls = new Set(write.mock.calls[0]![0].map((record) => record.url));
		expect(content).toBe(`${write.mock.calls[0]![0].length} records`);
		expect(urls).toContain('/docs/guides/intro/');
		expect(urls).not.toContain('/docs/guides/unlisted/');
	});
});

describe('collectionSearchIndexFile', () => {
	const docs = defineDocs(base);
	const collection = {
		name: 'dev',
		pages: [
			{
				entry: { slug: 'index', segments: ['index'], title: 'Overview' },
				path: '/dev',
				section: 'Developers',
			},
			{
				entry: { slug: 'secret', segments: ['secret'], title: 'Secret', search: false },
				path: '/dev/secret',
				section: 'Developers',
			},
		],
	};

	it("indexes only the collection's pages, at the Site Paths and sections the site gives, read under its name", async () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo');
		const write = vi.fn((records: readonly SearchRecord[]) => JSON.stringify(records));
		const provider: SearchProvider = { name: 'recording', write, load: () => ({ search: () => [] }) };

		await collectionSearchIndexFile(docs, collection, { provider }).content({ params: {}, appConfig });

		expect(
			write.mock.calls[0]![0].map(({ id, url, anchor, heading, section }) => ({
				id,
				url,
				anchor,
				heading,
				section,
			})),
		).toEqual([
			{
				id: 'index#from-devindex',
				url: '/repo/dev',
				anchor: 'from-devindex',
				heading: 'From dev/index',
				section: 'Developers',
			},
		]);
	});

	it("keeps an area's pages out of the docs index and the docs pages out of the area's index", async () => {
		const urlsWritten = async (build: (provider: SearchProvider) => ReturnType<typeof searchIndexFile>) => {
			const write = vi.fn((records: readonly SearchRecord[]) => JSON.stringify(records));
			await build({ name: 'recording', write, load: () => ({ search: () => [] }) }).content({
				params: {},
				appConfig,
			});
			return write.mock.calls[0]![0].map((record) => record.url);
		};

		const docsUrls = await urlsWritten((provider) => searchIndexFile(docs, entries, { provider }));
		const areaUrls = await urlsWritten((provider) => collectionSearchIndexFile(docs, collection, { provider }));

		expect(docsUrls.length).toBeGreaterThan(0);
		expect(areaUrls.length).toBeGreaterThan(0);
		expect(docsUrls.every((url) => url.startsWith('/docs/'))).toBe(true);
		expect(areaUrls.every((url) => url.startsWith('/dev'))).toBe(true);
	});

	it('fails naming the mismatch when search is off', () => {
		expect(() =>
			collectionSearchIndexFile(defineDocs({ ...base, features: { search: false } }), collection),
		).toThrow('A route file exports collectionSearchIndexFile(), but features.search is off in defineDocs()');
	});
});
