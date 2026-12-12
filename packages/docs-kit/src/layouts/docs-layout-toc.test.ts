import '@ecopages/radiant/server/install-ssr-runtime';
import { renderToString } from '@ecopages/jsx/server';
import { describe, expect, it, vi } from 'vitest';
import { defineDocs } from '@ecopages/docs-kit/config';
import { DocsLayout, docsTocHeadingSelector } from '@ecopages/docs-kit/layouts';

/**
 * @remarks
 * A bare `renderToString()` writes no custom-element props, so `RuiToc` is replaced by one that prints the selector
 * it receives.
 */
vi.mock('@ecopages/radiant-ui/toc', () => ({
	RuiToc: ({ headingSelector }: { headingSelector: string }) => `[toc ${headingSelector}]`,
}));

describe('DocsLayout toc', () => {
	it("passes the toc option's selector to the table of contents", async () => {
		const docs = defineDocs({ site: { title: 'E', description: 'D' }, sections: {} });
		const toc = { headings: 'h2', exclude: '.demo' };

		const html = await renderToString(DocsLayout({ docs, nav: { sections: [] }, toc, children: 'Body' }));

		expect(html).toContain(`[toc ${docsTocHeadingSelector(toc)}]`);
	});
});
