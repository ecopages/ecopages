import '@ecopages/radiant/server/install-ssr-runtime';
import { renderToString } from '@ecopages/jsx/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineDocs } from '@ecopages/docs-kit/config';
import {
	BaseLayout,
	DocsLayout,
	DocsSearchPalette,
	DocsSidebarTriggers,
	docsBaseLayout,
	docsColorSchemeBootScript,
	docsLayout,
} from '@ecopages/docs-kit/layouts';

beforeEach(() => vi.stubEnv('__ECOPAGES_BASE_PATH__', ''));

const docs = defineDocs({
	site: {
		title: 'Example',
		description: 'An example product.',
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

	it('renders nested child pages in a sub-menu, resolves child badges, and builds the parent crumb', async () => {
		const nestedNav = {
			sections: [
				{
					id: 'guides',
					title: 'Guides',
					items: [
						{
							title: 'React',
							href: '/docs/guides/react/',
							children: [
								{
									title: 'Server components',
									href: '/docs/guides/react/server-components/',
									badge: 'experimental',
								},
							],
						},
					],
				},
			],
		};
		const html = await renderToString(
			DocsLayout({
				docs,
				nav: nestedNav,
				currentPath: '/docs/guides/react/server-components/',
				children: 'Body',
			}),
		);
		const sidebar = html.slice(0, html.indexOf('docs-breadcrumb'));
		const header = html.slice(html.indexOf('docs-layout__badges'), html.indexOf('docs-layout__article'));

		expect(sidebar).toContain('class="rui-sidebar__menu docs-layout__sub-menu"');
		expect(sidebar).toContain('aria-label="React links"');
		expect(sidebar).toContain('href="/docs/guides/react/server-components/"');
		expect(sidebar).toMatch(/docs-layout__sub-menu[\s\S]*data-badge="experimental"/u);
		expect(header).toContain('<span class="docs-badge__label">Experimental</span>');
		expect(breadcrumb(html)).toContain('href="/docs/guides/react/">React<');
		expect(breadcrumb(html)).toContain('Server components');
	});
});

describe('the labels', () => {
	const wiki = defineDocs({
		site: { title: 'Wiki', description: 'A wiki.' },
		sections: { guides: { title: 'Guides' } },
		root: '/wiki',
		labels: {
			docs: 'Wiki',
			searchLabel: 'Search the wiki',
			searchPlaceholder: 'Find a note',
			navigation: 'Wiki navigation',
			openNavigation: 'Open wiki navigation',
			closeNavigation: 'Close wiki navigation',
		},
	});
	const wikiNav = {
		sections: [{ id: 'guides', title: 'Guides', items: [{ title: 'Intro', href: '/wiki/guides/intro' }] }],
	};
	/**
	 * The palette's and the toggles' labels are element props, which the server HTML leaves out, so they are read from
	 * the rendered tree; the sidebar's name and the breadcrumb are in the HTML.
	 */
	const labelsOf = async (site: typeof docs, siteNav: typeof nav, currentPath: string) => ({
		html: await renderToString(docsLayout(site, { nav: siteNav })({ currentPath, children: 'Body' })),
		props: JSON.stringify([DocsSearchPalette({ docs: site }), DocsSidebarTriggers({ docs: site, sidebarId: 's' })]),
	});

	it("render the kit's wording by default", async () => {
		const { html, props } = await labelsOf(docs, nav, '/docs/guides/setup');

		for (const text of [
			'Search docs',
			'Search the docs',
			'Open documentation navigation',
			'Close documentation navigation',
		])
			expect(props).toContain(`"${text}"`);
		expect(html).toContain('aria-label="Documentation navigation"');
		expect(breadcrumb(html)).toContain('href="/docs/guides/intro">Docs<');
	});

	it("render the site's wording in the breadcrumb, the search palette and the sidebar instead", async () => {
		const { html, props } = await labelsOf(wiki, wikiNav, '/wiki/guides/intro');

		for (const text of ['Search the wiki', 'Find a note', 'Open wiki navigation', 'Close wiki navigation'])
			expect(props).toContain(`"${text}"`);
		expect(`${html}${props}`).not.toMatch(/>Docs<|search (the )?docs|documentation/iu);
		expect(html).toContain('aria-label="Wiki navigation"');
		expect(breadcrumb(html)).toContain('href="/wiki/guides/intro">Wiki<');
	});
});

describe('a section with a landing page', () => {
	const landingNav = {
		sections: [
			{
				id: 'guides',
				title: 'Guides',
				landing: { title: 'Guides overview', href: '/docs/guides' },
				items: [{ title: 'Intro', href: '/docs/guides/intro' }],
			},
		],
	};

	it('links its sidebar title to the landing page, current on the landing page itself', async () => {
		const onPage = await renderToString(
			DocsLayout({ docs, nav: landingNav, currentPath: '/docs/guides/intro', children: 'Body' }),
		);
		const onLanding = await renderToString(
			DocsLayout({ docs, nav: landingNav, currentPath: '/docs/guides', children: 'Body' }),
		);

		expect(onPage).toContain(
			'<a class="docs-layout__section-link" data-ref="menu-button" href="/docs/guides">Guides</a>',
		);
		expect(onLanding).toContain(
			'<a class="docs-layout__section-link" data-ref="menu-button" href="/docs/guides" aria-current="page">Guides</a>',
		);
		expect(onLanding).toContain('data-direction="next"');
	});

	it("shows the landing page's compact badge beside the section link, as a page link has its own", async () => {
		const badged = {
			sections: [
				{ ...landingNav.sections[0]!, landing: { ...landingNav.sections[0]!.landing, badge: 'experimental' } },
			],
		};
		const html = await renderToString(
			DocsLayout({ docs, nav: badged, currentPath: '/docs/guides/intro', children: 'Body' }),
		);
		const sidebar = html.slice(0, html.indexOf('docs-breadcrumb'));

		expect(sidebar).toMatch(
			/<span class="docs-nav-label"><a class="docs-layout__section-link"[^>]*>Guides<\/a>\s*<[^>]*data-badge="experimental"/u,
		);
	});
});

describe('page badges', () => {
	const badgedNav = {
		sections: [
			{
				id: 'guides',
				title: 'Guides',
				items: [
					{ title: 'Intro', href: '/docs/guides/intro', badge: 'experimental' },
					{ title: 'Setup', href: '/docs/guides/setup', badge: 'deprecated' },
				],
			},
		],
	};

	it('shows the kit flask in the sidebar, named by its label, and the label above the article, not in the breadcrumb', async () => {
		const html = await renderToString(
			DocsLayout({ docs, nav: badgedNav, currentPath: '/docs/guides/intro', children: 'Body' }),
		);
		const sidebar = html.slice(0, html.indexOf('docs-breadcrumb'));
		const header = html.slice(html.indexOf('docs-layout__badges'), html.indexOf('docs-layout__article'));

		expect(sidebar).toMatch(/data-badge="experimental"[^>]*aria-label="Experimental"[^>]*>\s*<svg/u);
		expect(html.slice(html.indexOf('docs-breadcrumb'), html.indexOf('</rui-breadcrumb>'))).not.toContain(
			'data-badge',
		);
		expect(header).toContain('<span class="docs-badge__label">Experimental</span>');
		expect(sidebar).toContain('<span class="docs-badge__label">Deprecated</span>');
	});

	it("renders each tone as radiant-ui's badge variant of the same meaning", async () => {
		const html = await renderToString(
			DocsLayout({ docs, nav: badgedNav, currentPath: '/docs/guides/intro', children: 'Body' }),
		);

		expect(html).toMatch(/class="[^"]*rui-badge--warning[^"]*"[^>]*data-badge="experimental"/u);
		expect(html).toMatch(/class="[^"]*rui-badge--destructive[^"]*"[^>]*data-badge="deprecated"/u);
	});

	it("replaces a kit badge whole, so a site badge under its key shows no kit icon, and shows a site badge's own icon", async () => {
		const site = defineDocs({
			site: { title: 'Example', description: 'D' },
			sections: {},
			badges: { experimental: { label: 'Beta' }, new: { label: 'New', icon: 'N!', tone: 'info' } },
		});
		const html = await renderToString(
			DocsLayout({
				docs: site,
				nav: {
					sections: [
						{
							id: 'guides',
							title: 'Guides',
							items: [
								{ title: 'A', href: '/a', badge: 'experimental' },
								{ title: 'B', href: '/b', badge: 'new' },
								{ title: 'C', href: '/c' },
							],
						},
					],
				},
				currentPath: '/c',
				children: 'Body',
			}),
		);

		expect(html).toContain('<span class="docs-badge__label">Beta</span>');
		expect(html).not.toMatch(/data-badge="experimental"[^>]*>\s*<svg/u);
		expect(html).toMatch(/class="[^"]*rui-badge--info[^"]*"[^>]*data-badge="new"[^>]*aria-label="New"[^>]*>N!/u);
		expect(html).not.toContain('docs-layout__badges');
	});
});

describe('the colour-scheme options', () => {
	const colorScheme = { storageKey: 'site-scheme', attribute: 'data-theme', queryKey: 'theme' };
	const site = defineDocs({ site: { title: 'E', description: 'D' }, sections: {}, colorScheme });

	it('reach the boot script and every theme toggle, so both save and mark the scheme alike', async () => {
		const html = await renderToString(DocsLayout({ docs: site, nav, children: 'Body' }));
		const attribute = `color-scheme="${JSON.stringify(colorScheme).replaceAll('"', '&quot;')}"`;

		expect(html.split(attribute)).toHaveLength(3);
		expect(docsColorSchemeBootScript(site)).toContain('"site-scheme"');
		expect(docsColorSchemeBootScript(site)).toContain('"data-theme"');
		expect(docsColorSchemeBootScript(site)).toContain('get("theme")');
	});

	it("leave the toggle without the attribute and the boot script on radiant-ui's defaults when the site gives none", async () => {
		const html = await renderToString(BaseLayout({ docs, children: 'Body' }));

		expect(html).not.toContain('color-scheme="');
		expect(docsColorSchemeBootScript(docs)).toContain('"rui-color-scheme"');
	});
});

describe('the site header', () => {
	it('renders afterBrand after the home link, and marks text and social links apart', async () => {
		const html = await renderToString(BaseLayout({ docs, afterBrand: 'v1.2.3', children: 'Body' }));
		const brandEnd = html.indexOf('</a>', html.indexOf('docs-site-header__brand'));

		expect(html.indexOf('v1.2.3')).toBeGreaterThan(brandEnd);
		expect(html.indexOf('v1.2.3')).toBeLessThan(html.indexOf('docs-site-header__nav'));
		expect(html).toMatch(
			/docs-site-header__link[^>]*href="\/docs\/guides\/intro\/"|href="\/docs\/guides\/intro\/"[^>]*docs-site-header__link/u,
		);
		expect(html).toContain('docs-site-header__social');
	});
});

describe('the header links', () => {
	it('take a target and rel, show an icon named by the label, and mark the breakpoint they hide below', async () => {
		const site = defineDocs({
			site: {
				title: 'E',
				description: 'D',
				nav: [
					{ label: 'Docs', href: '/docs', hideBelow: 'md' },
					{ label: 'Blog', href: 'https://blog.example.test', target: '_blank' },
					{
						label: 'Chat',
						href: 'https://chat.example.test',
						target: '_blank',
						rel: 'me',
						icon: 'CHAT-ICON',
					},
				],
			},
			sections: {},
		});
		const html = await renderToString(BaseLayout({ docs: site, children: 'Body' }));
		const links = [...html.matchAll(/<a [^>]*docs-site-header__link[^>]*>.*?<\/a>/gu)].map((match) => match[0]);

		expect(links).toHaveLength(3);
		expect(links[0]).toContain('data-hide-below="md"');
		expect(links[0]).not.toContain('target=');
		expect(links[0]).toContain('>Docs<');
		expect(links[1]).toContain('target="_blank"');
		expect(links[1]).toContain('rel="noopener noreferrer"');
		expect(links[2]).toContain('rel="me"');
		expect(links[2]).toContain('aria-label="Chat"');
		expect(links[2]).toContain('CHAT-ICON');
		expect(links[2]).not.toContain('>Chat<');
	});
});

describe('the social links and the colour-scheme toggle', () => {
	it('repeat in the docs drawer under their own persist id', async () => {
		const html = await renderToString(
			DocsLayout({ docs, nav, currentPath: '/docs/guides/setup', children: 'Body' }),
		);
		const drawer = html.slice(html.indexOf('docs-layout__drawer-actions'));

		expect(drawer).toContain('docs-site-header__social');
		expect(drawer).toContain('data-eco-persist="docs-sidebar-theme-toggle"');
		expect(html.match(/data-eco-persist="docs-theme-toggle"/gu)).toHaveLength(1);
	});

	it('render once, in the header, on a page without a drawer', async () => {
		const html = await renderToString(BaseLayout({ docs, children: 'Body' }));

		expect(html).toContain('docs-site-header__actions');
		expect(html).not.toContain('docs-layout__drawer-actions');
	});
});

describe('docsLayout', () => {
	const layout = docsLayout(docs, {
		nav,
		home: { label: 'Home', href: '/' },
		slots: { afterBrand: () => 'v9.9.9' },
	});

	it('renders the same page from props that went through JSON, as a layout entry sends them', async () => {
		const props = { currentPath: '/docs/guides/setup', markdownTwin: '/docs/guides/setup.md' };
		const roundTripped = JSON.parse(JSON.stringify(props)) as typeof props;

		expect(await renderToString(layout({ ...roundTripped, children: 'Body' }))).toBe(
			await renderToString(layout({ ...props, children: 'Body' })),
		);
	});

	it('adds the home crumb, the slots, the search palette and Copy for LLM for a page with a twin', async () => {
		const html = await renderToString(
			layout({ currentPath: '/docs/guides/setup', markdownTwin: '/docs/guides/setup.md', children: 'Body' }),
		);

		expect(breadcrumb(html)).toContain('Home');
		expect(html).toContain('v9.9.9');
		expect(html).toContain('<docs-search');
		expect(html).toContain('<docs-copy-for-llm');
	});

	it('searches the docs index unless the layout names another, which its palette persists under', async () => {
		const page = { currentPath: '/docs/guides/setup', children: 'Body' };
		const own = docsLayout(docs, { nav, searchIndex: '/dev/search-index.json' });

		const docsHtml = await renderToString(layout(page));
		const ownHtml = await renderToString(own(page));

		expect(docsHtml).toContain('<docs-search index-url="/search-index.json"');
		expect(docsHtml).toContain('data-eco-persist="docs-search"');
		expect(ownHtml).toContain('<docs-search index-url="/dev/search-index.json"');
		expect(ownHtml).toContain('data-eco-persist="docs-search:/dev/search-index.json"');
	});

	it('renders no Copy for LLM for a page without a twin', async () => {
		const html = await renderToString(layout({ currentPath: '/docs/guides/setup', children: 'Body' }));

		expect(html).not.toContain('<docs-copy-for-llm');
	});
});

describe('docsBaseLayout', () => {
	it('renders no search palette while search is off', async () => {
		const noSearch = defineDocs({
			site: { title: 'Example', description: 'D' },
			sections: {},
			features: { search: false },
		});

		expect(await renderToString(docsBaseLayout(noSearch)({ children: 'Body' }))).not.toContain('<docs-search');
		expect(await renderToString(docsBaseLayout(docs)({ children: 'Body' }))).toContain('<docs-search');
	});
});

describe('SiteFooter', () => {
	const trusted = defineDocs({
		site: { title: 'Example', description: 'D', trust: { privacy: '/privacy', about: '/about' } },
		sections: { guides: { title: 'Guides' } },
	});

	it('lists the trust links in both layouts, in a fixed order', async () => {
		const footer = (html: string) => html.slice(html.indexOf('<footer class="docs-site-footer">'));

		for (const html of [
			await renderToString(BaseLayout({ docs: trusted, children: 'Body' })),
			await renderToString(
				DocsLayout({ docs: trusted, nav, currentPath: '/docs/guides/intro', children: 'Body' }),
			),
		]) {
			expect(footer(html)).toMatch(/href="\/about\/">About<\/a>[\s\S]*href="\/privacy\/">Privacy<\/a>/u);
		}
	});

	it('renders no footer for a site without trust links', async () => {
		expect(await renderToString(BaseLayout({ docs, children: 'Body' }))).not.toContain('docs-site-footer');
	});
});
