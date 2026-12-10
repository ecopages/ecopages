import '@ecopages/radiant/server/install-ssr-runtime';
import { renderToString } from '@ecopages/jsx/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineDocs } from '@ecopages/docs-kit/config';
import { BaseLayout, DocsLayout } from '@ecopages/docs-kit/layouts';

const docs = defineDocs({
	site: {
		title: 'Example',
		nav: [{ label: 'Docs', href: '/docs/guides/intro' }],
		social: [{ label: 'GitHub', href: 'https://github.com/example/example', icon: 'github' }],
	},
	collection: { contentDir: 'content/docs', schema: z.object({ title: z.string() }) },
	sections: { guides: { title: 'Guides' } },
});

const nav = {
	sections: [
		{
			id: 'guides',
			title: 'Guides',
			items: [
				{ title: 'Intro', href: '/docs/guides/intro' },
				{ title: 'Setup', href: '/docs/guides/setup' },
			],
		},
	],
};

const breadcrumb = (html: string) => html.slice(html.indexOf('docs-breadcrumb'), html.indexOf('docs-layout__article'));

describe('DocsLayout', () => {
	it('builds the breadcrumb from the nav when no crumbs are given', async () => {
		const html = await renderToString(
			DocsLayout({ docs, nav, currentPath: '/docs/guides/setup', children: 'Body' }),
		);

		expect(breadcrumb(html)).toContain('Guides');
		expect(breadcrumb(html)).not.toContain('Home');
	});

	it('renders the crumbs it is given instead', async () => {
		const html = await renderToString(
			DocsLayout({
				docs,
				nav,
				currentPath: '/docs/guides/setup',
				crumbs: [
					{ label: 'Home', href: '/' },
					{ label: 'Setup', href: '/docs/guides/setup' },
				],
				children: 'Body',
			}),
		);

		expect(breadcrumb(html)).toContain('Home');
		expect(breadcrumb(html)).not.toContain('Guides');
	});
});

describe('the site header', () => {
	it('renders afterBrand after the home link, and marks text and social links apart', async () => {
		const html = await renderToString(BaseLayout({ docs, afterBrand: 'v1.2.3', children: 'Body' }));
		const brandEnd = html.indexOf('</a>', html.indexOf('docs-site-header__brand'));

		expect(html.indexOf('v1.2.3')).toBeGreaterThan(brandEnd);
		expect(html.indexOf('v1.2.3')).toBeLessThan(html.indexOf('docs-site-header__nav'));
		expect(html).toMatch(
			/docs-site-header__link[^>]*href="\/docs\/guides\/intro"|href="\/docs\/guides\/intro"[^>]*docs-site-header__link/u,
		);
		expect(html).toContain('docs-site-header__social');
	});
});

describe('the social links and the colour-scheme toggle', () => {
	it('repeat in the docs drawer under their own persist id, and the header hides its copy on narrow screens', async () => {
		const html = await renderToString(
			DocsLayout({ docs, nav, currentPath: '/docs/guides/setup', children: 'Body' }),
		);
		const drawer = html.slice(html.indexOf('docs-layout__drawer-actions'));

		expect(html).toContain('docs-site-header__actions docs-site-header__actions--wide');
		expect(drawer).toContain('docs-site-header__social');
		expect(drawer).toContain('data-eco-persist="docs-sidebar-theme-toggle"');
		expect(html.match(/data-eco-persist="docs-theme-toggle"/gu)).toHaveLength(1);
	});

	it('stay in the header of a page without a drawer', async () => {
		const html = await renderToString(BaseLayout({ docs, children: 'Body' }));

		expect(html).not.toContain('docs-site-header__actions--wide');
		expect(html).not.toContain('docs-layout__drawer-actions');
	});
});
