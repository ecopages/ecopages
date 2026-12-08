import type { EcoPagesAppConfig } from '@ecopages/core';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { rehypeHeadingIds } from '../mdx/rehype-heading-ids.ts';
import { rehypePierreCode } from '../mdx/rehype-pierre-code.ts';
import { remarkMermaid } from '../mdx/remark-mermaid.ts';
import { defineDocs } from './define-docs.ts';
import type { DefineDocsOptions } from './options.ts';

const base = {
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

const appConfig = { baseUrl: 'https://docs.example.test/', absolutePaths: { srcDir } } as EcoPagesAppConfig;

describe('defineDocs with every feature off', () => {
	const docs = defineDocs(base);

	it('adds no route, no sitemap URL and no plugin beyond the base preset', () => {
		expect(Object.keys(docs.files)).toEqual([]);
		// @ts-expect-error The twin factory exists only when markdownTwin is on.
		expect(docs.files.markdownTwin).toBeUndefined();
		// @ts-expect-error The llms.txt factory exists only when llmsTxt is on.
		expect(docs.files.llmsTxt).toBeUndefined();
		expect(docs.sitemap.extraUrls).toEqual([]);
		expect(docs.mdx.remarkPlugins).not.toContain(remarkMermaid);
		expect(docs.mdx.rehypePlugins).toEqual([rehypeHeadingIds, rehypePierreCode]);
	});

	it('gives pages no Markdown twin', () => {
		expect(docs.urls.markdownTwin({ slug: 'guides/intro' })).toBeNull();
	});
});

describe('defineDocs features', () => {
	it('adds the Mermaid plugin after the content plugins, and only that, when mermaid is on', () => {
		const off = defineDocs(base);
		const on = defineDocs({ ...base, features: { mermaid: true } });

		expect(on.mdx.remarkPlugins).toEqual([...off.mdx.remarkPlugins, remarkMermaid]);
		expect(on.mdx.rehypePlugins).toEqual(off.mdx.rehypePlugins);
		expect(Object.keys(on.files)).toEqual([]);
	});

	it('orders site plugins after the kit plugins, and presentation plugins after content ones', () => {
		const include = () => () => {};
		const style = () => () => {};
		const rehype = () => () => {};
		const docs = defineDocs({
			...base,
			features: { mermaid: true },
			mdx: { remarkPlugins: [include], presentationRemarkPlugins: [style], rehypePlugins: [rehype] },
		});

		expect(docs.mdx.remarkPlugins.slice(-3)).toEqual([include, remarkMermaid, style]);
		expect(docs.mdx.rehypePlugins).toEqual([rehypeHeadingIds, rehypePierreCode, rehype]);
	});

	it('lists a Markdown twin for each page without llms: false', async () => {
		const docs = defineDocs({ ...base, features: { markdownTwin: true } });
		const twin = docs.files.markdownTwin(entries);

		expect(await twin.paths?.({ appConfig, runtimeOrigin: 'http://localhost' })).toEqual([
			{ params: { slug: ['reference', 'cli'] } },
			{ params: { slug: ['guides', 'intro'] } },
			{ params: { slug: ['extras', 'faq'] } },
		]);
		expect(docs.urls.markdownTwin(entries[1]!)).toBe('/docs/guides/intro.md');
		expect(docs.urls.markdownTwin(entries[2]!)).toBeNull();
		expect(Object.keys(docs.files)).toEqual(['markdownTwin']);
	});

	it('writes llms.txt in sidebar order, linking twins with absolute URLs, and adds it to the sitemap', async () => {
		const docs = defineDocs({
			...base,
			features: {
				markdownTwin: true,
				llmsTxt: {
					title: 'Example',
					summary: 'An example product.',
					preambleFile: 'llms-preamble.md',
					extraSections: [{ title: 'Agent skill', links: [{ title: 'Skill index', path: '/skill.txt' }] }],
				},
			},
		});

		expect(await docs.files.llmsTxt(entries).content({ params: {}, appConfig })).toBe(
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
				'- [Intro](https://docs.example.test/docs/guides/intro.md)',
				'',
				'## Reference',
				'',
				'- [CLI](https://docs.example.test/docs/reference/cli.md)',
				'',
				'## extras',
				'',
				'- [FAQ](https://docs.example.test/docs/extras/faq.md)',
				'',
				'## Agent skill',
				'',
				'- [Skill index](https://docs.example.test/skill.txt)',
				'',
			].join('\n'),
		);
		expect(docs.sitemap.extraUrls).toEqual(['/llms.txt']);
	});

	it('lists an undeclared section named like an Object property', async () => {
		const docs = defineDocs({ ...base, features: { llmsTxt: { title: 'Example' } } });
		const constructorEntry = { slug: 'constructor/intro', segments: ['constructor', 'intro'], title: 'Ctor' };

		expect(await docs.files.llmsTxt([constructorEntry]).content({ params: {}, appConfig })).toContain(
			'## constructor\n\n- [Ctor](https://docs.example.test/docs/constructor/intro)\n',
		);
	});

	it('reads the preamble file each time llms.txt is generated, and names a missing one', async () => {
		const file = path.join(srcDir, 'edited-preamble.md');
		writeFileSync(file, 'First.\n');
		const docs = defineDocs({ ...base, features: { llmsTxt: { title: 'E', preambleFile: 'edited-preamble.md' } } });
		const llms = docs.files.llmsTxt(entries);

		expect(await llms.content({ params: {}, appConfig })).toContain('\nFirst.\n');
		writeFileSync(file, 'Second.\n');
		expect(await llms.content({ params: {}, appConfig })).toContain('\nSecond.\n');
		rmSync(file);
		await expect(llms.content({ params: {}, appConfig })).rejects.toThrow(`${file} does not exist`);
	});

	it('links HTML pages from llms.txt when the site has no twins', async () => {
		const docs = defineDocs({ ...base, features: { llmsTxt: { title: 'Example' } } });

		expect(await docs.files.llmsTxt(entries).content({ params: {}, appConfig })).toContain(
			'- [Intro](https://docs.example.test/docs/guides/intro)\n',
		);
	});
});

describe('defineDocs options', () => {
	it.each([
		[{ ...base, feature: {} }, 'options.feature is not an option'],
		[{ ...base, features: { mermiad: true } }, 'features.mermiad is not an option'],
		[{ ...base, features: { markdownTwin: 'yes' } }, 'features.markdownTwin must be a boolean'],
		[{ ...base, features: { llmsTxt: {} } }, 'features.llmsTxt.title must be a non-empty string'],
		[{ ...base, site: { origin: 'https://docs.example.test' } }, 'options.site is not an option'],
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
