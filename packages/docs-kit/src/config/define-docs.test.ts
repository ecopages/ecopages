import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineDocs } from './define-docs.ts';
import type { DefineDocsOptions } from './options.ts';

const base = {
	site: { title: 'Example' },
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

	it('joins the app baseUrl and a Site Path into an absolute URL', () => {
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test/');
		const { urls } = defineDocs(base);
		expect(urls.absolute('/docs/a')).toBe('https://x.test/docs/a');
		expect(urls.absolute('/')).toBe('https://x.test/');
	});

	it('puts every link and absolute URL under the app basePath, and keeps Site Paths and external URLs as they are', () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo');
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test');
		const { urls, sitemap } = defineDocs({ ...base, features: { markdownTwin: true, llmsTxt: { title: 'E' } } });

		expect(urls.page({ slug: 'guides/intro' })).toBe('/docs/guides/intro');
		expect(sitemap.extraUrls).toEqual(['/llms.txt']);
		expect(urls.href(urls.page({ slug: 'guides/intro' }))).toBe('/repo/docs/guides/intro');
		expect(urls.href('/')).toBe('/repo/');
		expect(urls.href('https://github.com/ecopages')).toBe('https://github.com/ecopages');
		expect(urls.absolute('/llms.txt')).toBe('https://x.test/repo/llms.txt');
		expect(urls.searchIndex()).toBe('/repo/search-index.json');
	});

	it('rejects a link that is neither a Site Path nor an absolute URL', () => {
		const { urls } = defineDocs(base);
		expect(() => urls.href('docs/a')).toThrow(TypeError);
		expect(() => urls.href('//cdn.test/a')).toThrow(TypeError);
	});

	it('gives the site identity, with no header or social links when the options leave them out', () => {
		expect(defineDocs(base).site).toEqual({ title: 'Example', nav: [], social: [] });
		const site = {
			title: 'Example',
			logo: { light: '/logo-light.svg', dark: '/logo-dark.svg', alt: 'Example', replacesTitle: true },
			nav: [{ label: 'Docs', href: '/docs/guides/intro' }],
			social: [{ label: 'GitHub', href: 'https://github.com/ecopages', icon: 'github' as const }],
		};
		expect(defineDocs({ ...base, site }).site).toEqual(site);
	});
});

describe('defineDocs options', () => {
	it.each([
		[{ ...base, feature: {} }, 'options.feature is not an option'],
		[{ ...base, features: { mermiad: true } }, 'features.mermiad is not an option'],
		[{ ...base, features: { markdownTwin: 'yes' } }, 'features.markdownTwin must be a boolean'],
		[{ ...base, features: { headingAnchors: 'off' } }, 'features.headingAnchors must be a boolean'],
		[{ ...base, features: { llmsTxt: {} } }, 'features.llmsTxt.title must be a non-empty string'],
		[{ ...base, site: { title: 'E', origin: 'https://docs.example.test' } }, 'site.origin is not an option'],
		[{ ...base, site: {} }, 'site.title must be a non-empty string'],
		[{ ...base, site: { title: 'E', logo: { src: 'logo.svg' } } }, 'site.logo.src must be a Site Path'],
		[{ ...base, site: { title: 'E', logo: { light: '/l.svg' } } }, 'site.logo.dark must be a Site Path'],
		[
			{ ...base, site: { title: 'E', logo: { src: '/a.svg', light: '/l.svg', dark: '/d.svg' } } },
			'site.logo takes either src or light and dark',
		],
		[
			{ ...base, site: { title: 'E', nav: [{ label: 'Docs', href: 'docs' }] } },
			'site.nav[0].href must be a Site Path',
		],
		[
			{ ...base, site: { title: 'E', social: [{ label: 'GH', href: '/gh', icon: 'github' }] } },
			'site.social[0].href must be an absolute http(s) URL',
		],
		[
			{ ...base, site: { title: 'E', social: [{ label: 'GH', href: 'https://x.test', icon: 'myspace' }] } },
			'site.social[0].icon must be one of: github',
		],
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
