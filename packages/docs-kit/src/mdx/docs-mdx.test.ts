import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineDocs } from '../config/define-docs.ts';
import { docsMdx } from './docs-mdx.ts';
import { rehypeHeadingAnchors } from './rehype-heading-anchors.ts';
import { rehypeHeadingIds } from './rehype-heading-ids.ts';
import { rehypePierreCode } from './rehype-pierre-code.ts';
import { rehypeTableRegions } from './rehype-table-regions.ts';
import { remarkMermaid } from './remark-mermaid.ts';

const base = {
	site: { title: 'Example', description: 'An example product.' },
	collection: { contentDir: 'content/docs', schema: z.object({ title: z.string() }) },
	sections: { guides: { title: 'Guides' } },
};

describe('docsMdx', () => {
	it('adds heading anchors after the heading ids by default, then code and table regions', () => {
		const mdx = docsMdx(defineDocs(base));

		expect(mdx.remarkPlugins).not.toContain(remarkMermaid);
		expect(mdx.rehypePlugins).toEqual([
			rehypeHeadingIds,
			rehypeHeadingAnchors,
			rehypePierreCode,
			rehypeTableRegions,
		]);
	});

	it('leaves heading anchors out when headingAnchors is false', () => {
		const mdx = docsMdx(defineDocs({ ...base, features: { headingAnchors: false } }));

		expect(mdx.rehypePlugins).toEqual([rehypeHeadingIds, rehypePierreCode, rehypeTableRegions]);
	});

	it('adds the Mermaid plugin after the content plugins, and only that, when mermaid is on', () => {
		const off = docsMdx(defineDocs(base));
		const on = docsMdx(defineDocs({ ...base, features: { mermaid: true } }));

		expect(on.remarkPlugins).toEqual([...off.remarkPlugins, remarkMermaid]);
		expect(on.rehypePlugins).toEqual(off.rehypePlugins);
	});

	it('orders site plugins after the kit plugins, and presentation plugins after content ones', () => {
		const include = () => () => {};
		const style = () => () => {};
		const rehype = () => () => {};
		const mdx = docsMdx(defineDocs({ ...base, features: { mermaid: true } }), {
			remarkPlugins: [include],
			presentationRemarkPlugins: [style],
			rehypePlugins: [rehype],
		});

		expect(mdx.remarkPlugins.slice(-3)).toEqual([include, remarkMermaid, style]);
		expect(mdx.rehypePlugins).toEqual([
			rehypeHeadingIds,
			rehypeHeadingAnchors,
			rehypePierreCode,
			rehypeTableRegions,
			rehype,
		]);
	});
});
