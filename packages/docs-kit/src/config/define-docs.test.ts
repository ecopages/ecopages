import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineDocs } from './define-docs.ts';
import type { DefineDocsOptions } from './options.ts';

const base = {
	collection: { contentDir: 'content/docs', schema: z.object({ title: z.string() }) },
	sections: { guides: { title: 'Guides' }, reference: { title: 'Reference' } },
} satisfies DefineDocsOptions;

describe('defineDocs', () => {
	it('with every feature off, adds no sitemap URL and gives pages no Markdown twin', () => {
		const docs = defineDocs(base);

		expect(docs.sitemap.extraUrls).toEqual([]);
		expect(docs.urls.page({ slug: 'guides/intro' })).toBe('/docs/guides/intro');
		expect(docs.urls.markdownTwin({ slug: 'guides/intro' })).toBeNull();
	});

	it('gives a twin to each page without llms: false when markdownTwin is on', () => {
		const docs = defineDocs({ ...base, features: { markdownTwin: true } });

		expect(docs.urls.markdownTwin({ slug: 'guides/intro' })).toBe('/docs/guides/intro.md');
		expect(docs.urls.markdownTwin({ slug: 'guides/hidden', llms: false })).toBeNull();
	});

	it('adds llms.txt to the sitemap when llmsTxt is on', () => {
		expect(defineDocs({ ...base, features: { llmsTxt: { title: 'E' } } }).sitemap.extraUrls).toEqual(['/llms.txt']);
	});

	it('describes the content collection under its name, docs by default', () => {
		const orderBy = () => 0;
		const docs = defineDocs({ ...base, collection: { ...base.collection, name: 'guides', orderBy } });

		expect(defineDocs(base).collectionName).toBe('docs');
		expect(docs.collections).toEqual({
			guides: { contentDir: 'content/docs', schema: base.collection.schema, orderBy, entryType: undefined },
		});
	});

	it('joins an origin and a pathname into an absolute URL', () => {
		const { urls } = defineDocs(base);

		expect(urls.absolute('/docs/a', 'https://x.test/')).toBe('https://x.test/docs/a');
		expect(urls.absolute('/', 'https://x.test')).toBe('https://x.test/');
	});
});

describe('defineDocs options', () => {
	it.each([
		[{ ...base, feature: {} }, 'options.feature is not an option'],
		[{ ...base, features: { mermiad: true } }, 'features.mermiad is not an option'],
		[{ ...base, features: { markdownTwin: 'yes' } }, 'features.markdownTwin must be a boolean'],
		[{ ...base, features: { llmsTxt: {} } }, 'features.llmsTxt.title must be a non-empty string'],
		[{ ...base, site: { origin: 'https://docs.example.test' } }, 'options.site is not an option'],
		[{ ...base, mdx: { remarkPlugins: [] } }, 'options.mdx is not an option'],
		[
			{ ...base, features: { llmsTxt: { title: 'T', preamble: '## Read' } } },
			'features.llmsTxt.preamble is not an option',
		],
		[
			{ ...base, features: { llmsTxt: { title: 'T', preambleFile: '/abs/preamble.md' } } },
			'features.llmsTxt.preambleFile must be a path relative to the app srcDir',
		],
		[{ ...base, sections: { guides: {} } }, 'sections.guides.title must be a string'],
		[{ ...base, collection: { ...base.collection, schema: {} } }, 'collection.schema must be a Standard Schema'],
		[
			{ ...base, extract: { components: { x: { Y: 'rule' } } } },
			'extract.components["x"].Y must be a rule function',
		],
		[
			{
				...base,
				features: {
					llmsTxt: { title: 'T', extraSections: [{ title: 'S', links: [{ title: 'L', path: 'x' }] }] },
				},
			},
			'features.llmsTxt.extraSections[0].links[0].path must be a site-relative path',
		],
	])('fails at config load naming the bad key: %#', (options, message) => {
		expect(() => defineDocs(options as never)).toThrow(message);
	});
});
