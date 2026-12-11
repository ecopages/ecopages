import '@ecopages/radiant/server/install-ssr-runtime';
import type { EcoPagesAppConfig, PageMetadataProps } from '@ecopages/core';
import { renderToString } from '@ecopages/jsx/server';
import { describe, expect, it, vi } from 'vitest';
import { defineDocs } from '@ecopages/docs-kit/config';
import { docsErrorPage, docsPage } from '@ecopages/docs-kit/page';

const docs = defineDocs({
	site: { title: 'Example', description: 'An example product.' },
	sections: { guides: { title: 'Guides' } },
});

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

	it('lists a path per entry, and fails the build naming an entry outside a section', async () => {
		expect(await page.paths?.({} as never)).toEqual([
			{ params: { slug: ['guides', 'intro'] } },
			{ params: { slug: ['guides', 'hidden'] } },
		]);
		const flat = docsPage(docs, { entries: [{ slug: 'intro', segments: ['intro'], title: 'Intro' }] }, server);
		await expect(flat.paths?.({} as never)).rejects.toThrow('The docs entry "intro" is not in a section');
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
			url: '/docs/guides/intro',
			markdownTwin: '/docs/guides/intro.md',
			ogType: 'article',
			breadcrumbs: [
				{ label: 'Docs', href: '/docs/guides/intro' },
				{ label: 'Guides', href: '/docs/guides/intro' },
				{ label: 'Intro', href: '/docs/guides/intro' },
			],
		});
		await expect(page.props!({ params: { slug: ['guides', 'missing'] } } as never)).rejects.toMatchObject({
			status: 404,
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

		expect(props).toEqual({ currentPath: '/docs/guides/intro', markdownTwin: '/docs/guides/intro.md' });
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

	it('renders the entry MDX', async () => {
		expect(await page.render!({ slug: 'guides/intro' } as never)).toBe('MDX of guides/intro');
	});
});

describe('docsErrorPage', () => {
	it('renders the not-found view, linking to the first docs page and llms.txt', async () => {
		const page = docsErrorPage(docs, { entries });
		const html = await renderToString(await page.render!({ status: 404 } as never));

		expect(html).toContain('Page Not Found');
		expect(html).toContain('href="/docs/guides/intro"');
		expect(html).toContain('href="/llms.txt"');
		expect(page.metadata!({ appConfig } as never)).toEqual(appConfig.defaultMetadata);
	});

	it('renders the error view with the message and stack', async () => {
		const html = await renderToString(
			await docsErrorPage(docs).render!({ status: 500, message: 'Boom', stack: 'at x' } as never),
		);

		expect(html).toContain('Something went wrong');
		expect(html).toContain('Boom');
		expect(html).toContain('<pre class="docs-error__stack">at x</pre>');
	});
});
