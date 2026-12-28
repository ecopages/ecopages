import '@ecopages/radiant/server/install-ssr-runtime';
import type { EcoPagesAppConfig, PageMetadataProps } from '@ecopages/core';
import { renderToString } from '@ecopages/jsx/server';
import { describe, expect, it, vi } from 'vitest';
import { defineDocs } from '@ecopages/docs-kit/config';
import { docsErrorPage, docsPage } from '@ecopages/docs-kit/page';

const docsOptions = {
	site: { title: 'Example', description: 'An example product.' },
	sections: { guides: { title: 'Guides' } },
};
const docs = defineDocs(docsOptions);

const entries = [
	{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro', description: 'Start here.' },
	{ slug: 'guides/hidden', segments: ['guides', 'hidden'], title: 'Hidden', llms: false },
];

const server = {
	getComponent: vi.fn(async (slug: string) => () => `MDX of ${slug}`),
	getEntryDependencies: vi.fn(async () => ({})),
};

const appConfig = { defaultMetadata: { title: 'Example', description: 'An example product.' } } as EcoPagesAppConfig;

describe('docsPage', () => {
	const page = docsPage(docs, { entries }, server);

	it('lists a path per entry, a section landing page at /docs/<section>, and fails the build naming an entry outside a section', async () => {
		expect(await page.paths?.({} as never)).toEqual([
			{ params: { slug: ['guides', 'intro'] } },
			{ params: { slug: ['guides', 'hidden'] } },
			{ params: { slug: ['guides'] } },
		]);
		const flat = docsPage(docs, { entries: [{ slug: 'intro', segments: ['intro'], title: 'Intro' }] }, server);
		await expect(flat.paths?.({} as never)).rejects.toThrow(
			'The docs entry "intro" is not in a section: move it to content/docs/<section>/intro.mdx, or to content/docs/intro/index.mdx',
		);
		const landing = { slug: 'guides/index', segments: ['guides', 'index'], title: 'Guides overview' };
		const withLanding = docsPage(docs, { entries: [landing, ...entries] }, server);

		expect(await withLanding.paths?.({} as never)).toEqual([
			{ params: { slug: ['guides'] } },
			{ params: { slug: ['guides', 'intro'] } },
			{ params: { slug: ['guides', 'hidden'] } },
		]);
		const props = await withLanding.props!({ params: { slug: ['guides'] } } as never);
		expect(withLanding.metadata!({ props, appConfig } as never)).toMatchObject({
			url: '/docs/guides/',
			markdownTwin: '/docs/guides.md',
			breadcrumbs: [
				{ label: 'Docs', href: '/docs/guides/' },
				{ label: 'Guides overview', href: '/docs/guides/' },
			],
		});
	});

	it('gives a page its title, twin, URL and breadcrumb trail, and 404 for a URL with no entry', async () => {
		const props = await page.props!({ params: { slug: ['guides', 'intro'] } } as never);
		const metadata = page.metadata!({ props, appConfig } as never) as PageMetadataProps & Record<string, unknown>;

		expect(props).toEqual({
			slug: 'guides/intro',
			title: 'Intro | Example',
			description: 'Start here.',
			markdownTwin: '/docs/guides/intro.md',
		});
		expect(metadata).toMatchObject({
			title: 'Intro | Example',
			url: '/docs/guides/intro/',
			markdownTwin: '/docs/guides/intro.md',
			ogType: 'article',
			breadcrumbs: [
				{ label: 'Docs', href: '/docs/guides/intro/' },
				{ label: 'Guides', href: '/docs/guides/intro/' },
				{ label: 'Intro', href: '/docs/guides/intro/' },
			],
		});
		await expect(page.props!({ params: { slug: ['guides', 'missing'] } } as never)).rejects.toMatchObject({
			status: 404,
		});
	});

	it('serves the pages of the root / at the site root, with the same params and the labelled first crumb', async () => {
		const atRoot = defineDocs({ ...docsOptions, root: '/', labels: { docs: 'Wiki' } });
		const rootPage = docsPage(atRoot, { entries }, server);
		const props = await rootPage.props!({ params: { slug: ['guides', 'intro'] } } as never);

		expect(await rootPage.paths?.({} as never)).toEqual(await page.paths?.({} as never));
		expect(rootPage.metadata!({ props, appConfig } as never)).toMatchObject({
			url: '/guides/intro/',
			markdownTwin: '/guides/intro.md',
			breadcrumbs: [
				{ label: 'Wiki', href: '/guides/intro/' },
				{ label: 'Guides', href: '/guides/intro/' },
				{ label: 'Intro', href: '/guides/intro/' },
			],
		});
	});

	it('uses the title option and the site description for an entry without one', async () => {
		const titled = docsPage(docs, { entries }, server, { title: (entry) => `Docs | ${entry.title}` });
		const props = await titled.props!({ params: { slug: ['guides', 'hidden'] } } as never);

		expect(props.title).toBe('Docs | Hidden');
		expect(titled.metadata!({ props, appConfig } as never)).toMatchObject({
			description: 'An example product.',
			markdownTwin: null,
		});
	});

	it('passes its layout plain data that survives JSON', () => {
		const layout = page.layout as { props: (context: unknown) => Record<string, unknown> };
		const props = layout.props({ params: { slug: ['guides', 'intro'] } });

		expect(props).toEqual({ currentPath: '/docs/guides/intro/', markdownTwin: '/docs/guides/intro.md' });
		expect(JSON.parse(JSON.stringify(props))).toEqual(props);
		expect(layout.props({ params: { slug: ['nope'] } })).toEqual({});
	});

	it("loads the dependencies of the entry's slug", async () => {
		server.getEntryDependencies.mockResolvedValueOnce({ stylesheets: ['/entry.css'] });

		const { dependencies } = page;
		if (typeof dependencies !== 'function') throw new Error('docsPage() must give dependencies as a function.');

		expect(await dependencies({ props: { slug: 'guides/intro' } } as never)).toEqual({
			stylesheets: ['/entry.css'],
		});
		expect(server.getEntryDependencies).toHaveBeenCalledWith('guides/intro');
	});

	it('merges the dependencies option after the entry ones, given once or per entry', async () => {
		const call = async (options: Parameters<typeof docsPage>[3], slug: string) => {
			const { dependencies } = docsPage(docs, { entries }, server, options);
			if (typeof dependencies !== 'function') throw new Error('docsPage() must give dependencies as a function.');
			return dependencies({ props: { slug } } as never);
		};
		server.getEntryDependencies.mockResolvedValue({ stylesheets: ['/entry.css'] });

		expect(await call({ dependencies: { scripts: ['./demo.script.ts'] } }, 'guides/intro')).toEqual({
			contributions: [{ stylesheets: ['/entry.css'] }, { scripts: ['./demo.script.ts'] }],
		});
		const perEntry = vi.fn((entry: { slug: string }) =>
			entry.slug === 'guides/intro' ? { scripts: ['./intro.script.ts'] } : undefined,
		);
		expect(await call({ dependencies: perEntry }, 'guides/intro')).toEqual({
			contributions: [{ stylesheets: ['/entry.css'] }, { scripts: ['./intro.script.ts'] }],
		});
		expect(await call({ dependencies: perEntry }, 'guides/hidden')).toEqual({ stylesheets: ['/entry.css'] });
		expect(perEntry).toHaveBeenCalledWith(entries[0]);
		server.getEntryDependencies.mockReset();
		server.getEntryDependencies.mockImplementation(async () => ({}));
	});

	it("renders the site's layout component instead of the kit's, keeping the options' breadcrumb trail", async () => {
		const component = vi.fn(({ children }: { children: unknown }) => `<site>${String(children)}</site>`);
		const custom = docsPage(docs, { entries }, server, {
			layout: { component, home: { label: 'Home', href: '/' } },
		});
		const props = await custom.props!({ params: { slug: ['guides', 'intro'] } } as never);

		expect((custom.layout as { component: unknown }).component).toBe(component);
		expect(custom.metadata!({ props, appConfig } as never)).toMatchObject({
			breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Docs' }, { label: 'Guides' }, { label: 'Intro' }],
		});
	});

	it('renders the entry MDX', async () => {
		expect(await page.render!({ slug: 'guides/intro' } as never)).toBe('MDX of guides/intro');
	});

	it('serves a nested group parent at /docs/<section>/<group>/ and children underneath with parent breadcrumbs', async () => {
		const nestedEntries = [
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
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
		const nestedPage = docsPage(docs, { entries: nestedEntries }, server);

		expect(await nestedPage.paths?.({} as never)).toEqual([
			{ params: { slug: ['guides', 'intro'] } },
			{ params: { slug: ['guides', 'react', 'server-components'] } },
			{ params: { slug: ['guides', 'react'] } },
			{ params: { slug: ['guides'] } },
		]);

		const parentProps = await nestedPage.props!({ params: { slug: ['guides', 'react'] } } as never);
		expect(parentProps).toMatchObject({
			slug: 'guides/react/index',
			markdownTwin: '/docs/guides/react.md',
		});
		expect(nestedPage.metadata!({ props: parentProps, appConfig } as never)).toMatchObject({
			url: '/docs/guides/react/',
			breadcrumbs: [
				{ label: 'Docs', href: '/docs/guides/intro/' },
				{ label: 'Guides', href: '/docs/guides/intro/' },
				{ label: 'React', href: '/docs/guides/react/' },
			],
		});

		const childProps = await nestedPage.props!({
			params: { slug: ['guides', 'react', 'server-components'] },
		} as never);
		expect(childProps).toMatchObject({
			slug: 'guides/react/server-components',
			markdownTwin: '/docs/guides/react/server-components.md',
		});
		expect(nestedPage.metadata!({ props: childProps, appConfig } as never)).toMatchObject({
			url: '/docs/guides/react/server-components/',
			breadcrumbs: [
				{ label: 'Docs', href: '/docs/guides/intro/' },
				{ label: 'Guides', href: '/docs/guides/intro/' },
				{ label: 'React', href: '/docs/guides/react/' },
				{ label: 'Server components', href: '/docs/guides/react/server-components/' },
			],
		});

		const sectionHtml = await renderToString(await nestedPage.render!({ slug: 'guides/index' } as never));
		expect(sectionHtml).toMatch(
			/<li><a href="\/docs\/guides\/react\/">React<\/a><p>React integration\.<\/p><ul><li><a href="\/docs\/guides\/react\/server-components\/">Server components<\/a><p>Render on the server\.<\/p><\/li><\/ul><\/li>/u,
		);
	});
});

describe('docsPage for a section without a landing page', () => {
	const badged = defineDocs({ ...docsOptions, badges: { beta: { label: 'Beta', tone: 'info' } } });
	const sectionEntries = [
		...entries,
		{ slug: 'reference/cli', segments: ['reference', 'cli'], title: 'CLI', badge: 'beta' },
	];

	it('serves a generated landing page at the section URL, with its twin, title and breadcrumb trail', async () => {
		const page = docsPage(badged, { entries: [...sectionEntries] }, server);
		const props = await page.props!({ params: { slug: ['guides'] } } as never);
		const layout = page.layout as { props: (context: unknown) => Record<string, unknown> };

		expect(props).toEqual({
			slug: 'guides/index',
			title: 'Guides | Example',
			description: undefined,
			markdownTwin: '/docs/guides.md',
		});
		expect(page.metadata!({ props, appConfig } as never)).toMatchObject({
			title: 'Guides | Example',
			description: 'An example product.',
			url: `/docs/guides/`,
			markdownTwin: '/docs/guides.md',
			breadcrumbs: [
				{ label: 'Docs', href: `/docs/guides/intro/` },
				{ label: 'Guides', href: `/docs/guides/` },
			],
		});
		expect(layout.props({ params: { slug: ['reference'] } })).toEqual({
			currentPath: `/docs/reference/`,
			markdownTwin: '/docs/reference.md',
		});
	});

	it("lists the section's pages with their badges and descriptions, and loads no entry module", async () => {
		const page = docsPage(badged, { entries: sectionEntries }, server, {
			dependencies: { scripts: ['./demo.script.ts'] },
		});
		const { dependencies } = page;
		if (typeof dependencies !== 'function') throw new Error('docsPage() must give dependencies as a function.');
		server.getComponent.mockClear();
		server.getEntryDependencies.mockClear();

		const guides = await renderToString(await page.render!({ slug: 'guides/index' } as never));
		const reference = await renderToString(await page.render!({ slug: 'reference/index' } as never));

		expect(guides).toContain('<h1>Guides</h1>');
		expect(guides).toMatch(/<a href="\/docs\/guides\/intro\/">Intro<\/a>\s*<p>Start here\.<\/p>/u);
		expect(guides).toContain('<a href="/docs/guides/hidden/">Hidden</a>');
		expect(reference).toContain('<a href="/docs/reference/cli/">CLI</a>');
		expect(reference).toContain('Beta');
		expect(await dependencies({ props: { slug: 'guides/index' } } as never)).toEqual({});
		expect(server.getComponent).not.toHaveBeenCalled();
		expect(server.getEntryDependencies).not.toHaveBeenCalled();
	});

	it('names the generated page with the title option, and serves it at the section under the root /', async () => {
		const atRoot = defineDocs({ ...docsOptions, root: '/' });
		const page = docsPage(atRoot, { entries }, server, { title: (entry) => `Docs | ${entry.title}` });
		const props = await page.props!({ params: { slug: ['guides'] } } as never);

		expect(props.title).toBe('Docs | Guides');
		expect(page.metadata!({ props, appConfig } as never)).toMatchObject({
			url: '/guides/',
			markdownTwin: '/guides.md',
		});
	});

	it("keeps the site's crumbs option for the generated page", async () => {
		const crumbs = vi.fn(() => [{ label: 'Mine', href: '/mine' }]);
		const page = docsPage(docs, { entries }, server, { layout: { crumbs } });
		const props = await page.props!({ params: { slug: ['guides'] } } as never);

		expect(page.metadata!({ props, appConfig } as never)).toMatchObject({
			breadcrumbs: [{ label: 'Mine', href: '/mine' }],
		});
		expect(crumbs).toHaveBeenCalledWith('/docs/guides/');
	});
});

describe('docsErrorPage', () => {
	it('renders the not-found view, linking to the first docs page and llms.txt', async () => {
		const page = docsErrorPage(docs, { entries });
		const html = await renderToString(await page.render!({ status: 404, sitemapPath: null }));

		expect(html).toContain('Page Not Found');
		expect(html).toContain('href="/docs/guides/intro/"');
		expect(html).toContain('href="/llms.txt"');
		expect(page.metadata!({ appConfig } as never)).toEqual(appConfig.defaultMetadata);
	});

	it("links the first page under the docs root, in the site's labels", async () => {
		const wiki = defineDocs({ ...docsOptions, root: '/wiki', labels: { docs: 'Wiki', docsIndex: 'Wiki index' } });
		const html = await renderToString(
			await docsErrorPage(wiki, { entries }).render!({ status: 404, sitemapPath: null }),
		);

		expect(html).toContain('href="/wiki/guides/intro/"');
		expect(html).toMatch(/>\s*Wiki\s*</u);
		expect(html).toContain('>Wiki index</a>');
		expect(html).not.toMatch(/>\s*Docs\s*<|Documentation index/u);
	});

	it("renders in the site's layout when given one, with or without content", () => {
		const component = () => 'site layout';

		expect(docsErrorPage(docs, undefined, { layout: { component } }).layout).toBe(component);
		expect(docsErrorPage(docs, { entries }, { layout: { component } }).layout).toBe(component);
	});

	it.each([
		{
			when: 'the build writes the default sitemap',
			appConfig: { sitemapPath: '/sitemap.xml' },
			href: '/sitemap.xml',
		},
		{ when: 'it writes one under a custom file name', appConfig: { sitemapPath: '/map.xml' }, href: '/map.xml' },
		{
			when: 'ecopages start, which has no sitemap config, recorded one',
			appConfig: { sitemap: { enabled: false }, sitemapPath: '/map.xml' },
			href: '/map.xml',
		},
		{ when: 'the app writes none', appConfig: { sitemap: { enabled: false }, sitemapPath: null }, href: null },
	])('links the sitemap from the not-found view when $when', async ({ appConfig, href }) => {
		const page = docsErrorPage(docs, { entries });
		const props = await page.props!({ params: {}, appConfig } as never);
		const html = await renderToString(await page.render!({ status: 404, ...props }));

		expect(props).toEqual({ sitemapPath: href });
		expect(html.match(/<a href="([^"]+)">sitemap<\/a>/u)?.[1] ?? null).toBe(href);
	});

	it('renders the error view with the message and stack', async () => {
		const html = await renderToString(
			await docsErrorPage(docs).render!({ status: 500, message: 'Boom', stack: 'at x', sitemapPath: null }),
		);

		expect(html).toContain('Something went wrong');
		expect(html).toContain('Boom');
		expect(html).toContain('<pre class="docs-error__stack">at x</pre>');
	});
});
