import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineDocs } from './define-docs.ts';
import { docsFrontmatterSchema } from './frontmatter.ts';
import { DEFAULT_DOCS_LABELS } from './labels.ts';
import type { DefineDocsOptions } from './options.ts';
import { z } from 'zod';

const base = {
	site: { title: 'Example', description: 'An example product.' },
	sections: { guides: { title: 'Guides' }, reference: { title: 'Reference' } },
} satisfies DefineDocsOptions;

const allOff = {
	markdownTwin: false,
	llmsTxt: false,
	search: false,
	headingAnchors: false,
	notFoundTwin: false,
	homeTwin: false,
} as const;

function entry(slug: string, title: string, order?: number) {
	return { slug, segments: slug.split('/'), title, order };
}

describe('defineDocs', () => {
	afterEach(() => vi.unstubAllEnvs());

	it('turns on every feature but mermaid and the home twin by default, with llms.txt titled and summarized by the site', () => {
		const docs = defineDocs(base);

		expect(docs.features).toEqual({
			mermaid: false,
			markdownTwin: true,
			llmsTxt: { title: 'Example', summary: 'An example product.' },
			search: { groupBy: 'page', recentStorageKey: 'docs-search' },
			headingAnchors: true,
			notFoundTwin: true,
			homeTwin: false,
			agentSkills: false,
			versions: false,
		});
		expect(docs.sitemap.extraUrls).toEqual(['/llms.txt']);
		expect(docs.urls.markdownTwin({ slug: 'guides/intro' })).toBe('/docs/guides/intro.md');
		expect(docs.urls.markdownTwin({ slug: 'guides/hidden', llms: false })).toBeNull();
		expect(docs.urls.homeTwin()).toBe('/index.md');
	});

	it('with every feature off, adds no sitemap URL and gives pages no Markdown twin', () => {
		const docs = defineDocs({ ...base, features: allOff });

		expect(docs.features).toEqual({ ...allOff, mermaid: false, agentSkills: false, versions: false });
		expect(docs.sitemap.extraUrls).toEqual([]);
		expect(docs.urls.page({ slug: 'guides/intro' })).toBe('/docs/guides/intro/');
		expect(docs.urls.markdownTwin({ slug: 'guides/intro' })).toBeNull();
	});

	it('keeps the llms.txt and search options the site gives over the defaults', () => {
		const docs = defineDocs({
			...base,
			features: { llmsTxt: { title: 'Handbook' }, search: { groupBy: 'section' } },
		});

		expect(docs.features.llmsTxt).toEqual({ title: 'Handbook', summary: 'An example product.' });
		expect(docs.features.search).toEqual({ groupBy: 'section', recentStorageKey: 'docs-search' });
	});

	it('describes the docs collection with the kit schema and type, under content/docs, by default', async () => {
		const docs = defineDocs(base);
		const collection = docs.collections.docs!;

		expect(docs.collectionName).toBe('docs');
		expect(collection.contentDir).toBe('content/docs');
		expect(await collection.schema!['~standard'].validate({ title: 'A', order: '1' })).toEqual(
			await docsFrontmatterSchema['~standard'].validate({ title: 'A', order: '1' }),
		);
		expect(collection.entryType).toBe('@ecopages/docs-kit/config#DocsFrontmatter');
	});

	it('keeps the collection options the site gives', () => {
		const orderBy = () => 0;
		const docs = defineDocs({
			...base,
			collection: { name: 'guides', contentDir: 'content/guides', orderBy, entryType: './src/types#Guide' },
		});

		expect(docs.collections.guides).toMatchObject({
			contentDir: 'content/guides',
			orderBy,
			entryType: './src/types#Guide',
		});
	});

	it('orders entries by section key order, undeclared sections last and alphabetically, then order, then title', () => {
		const { orderBy } = defineDocs(base).collections.docs!;
		const entries = [
			entry('zeta/a', 'A'),
			entry('reference/cli', 'CLI'),
			entry('guides/setup', 'Setup', 2),
			entry('extras/faq', 'FAQ'),
			entry('guides/beta', 'Beta', 1),
			entry('guides/alpha', 'Alpha', 1),
		];

		expect([...entries].sort(orderBy).map((candidate) => candidate.slug)).toEqual([
			'guides/alpha',
			'guides/beta',
			'guides/setup',
			'reference/cli',
			'extras/faq',
			'zeta/a',
		]);
	});

	it('encodes each decoded slug segment in Page and Markdown twin links', () => {
		const { urls } = defineDocs(base);
		const entry = { slug: 'café/100% #?' };
		expect(urls.page(entry)).toBe('/docs/caf%C3%A9/100%25%20%23%3F/');
		expect(urls.markdownTwin(entry)).toBe('/docs/caf%C3%A9/100%25%20%23%3F.md');
		expect(urls.page({ slug: '100%/index' })).toBe('/docs/100%25/');
	});

	it('links a nav item of a slug with a # or a % by its encoded path', () => {
		const nav = defineDocs(base).nav([entry('guides/c# and 100%', 'Sharp')]);

		expect(nav.sections[0]?.items.map((item) => item.href)).toEqual(['/docs/guides/c%23%20and%20100%25/']);
	});

	it('serves a section index and a group index at their folders, while deeper indexes keep their slug', () => {
		const { urls } = defineDocs(base);

		expect(urls.page({ slug: 'guides/index' })).toBe('/docs/guides/');
		expect(urls.markdownTwin({ slug: 'guides/index' })).toBe('/docs/guides.md');
		expect(urls.page({ slug: 'guides/advanced/index' })).toBe('/docs/guides/advanced/');
		expect(urls.markdownTwin({ slug: 'guides/advanced/index' })).toBe('/docs/guides/advanced.md');
		expect(urls.page({ slug: 'guides/advanced/deep/index' })).toBe('/docs/guides/advanced/deep/index/');
	});

	it('nests <section>/<group>/* pages under <section>/<group>/index in docs.nav() at clean URLs', () => {
		const docs = defineDocs(base);
		const nav = docs.nav([
			entry('guides/intro', 'Intro', 1),
			entry('guides/react/server-components', 'Server components', 1),
			entry('guides/react/index', 'React', 2),
		]);

		expect(nav.sections[0]?.items).toEqual([
			{ title: 'Intro', href: '/docs/guides/intro/' },
			{
				title: 'React',
				href: '/docs/guides/react/',
				children: [{ title: 'Server components', href: '/docs/guides/react/server-components/' }],
			},
		]);
	});

	it("makes <section>/index its section's landing page, at /docs/<section>", () => {
		const nav = defineDocs(base).nav([entry('guides/intro', 'Intro'), entry('guides/index', 'Guides overview')]);

		expect(nav.sections[0]).toMatchObject({
			landing: { title: 'Guides overview', href: '/docs/guides/' },
			items: [{ title: 'Intro', href: '/docs/guides/intro/' }],
		});
	});

	it.each([
		['/docs', '/docs/guides/intro/', '/docs/guides/intro.md', '/docs/guides/', '/docs/guides.md'],
		['/wiki', '/wiki/guides/intro/', '/wiki/guides/intro.md', '/wiki/guides/', '/wiki/guides.md'],
		[
			'/team/wiki',
			'/team/wiki/guides/intro/',
			'/team/wiki/guides/intro.md',
			'/team/wiki/guides/',
			'/team/wiki/guides.md',
		],
		['/', '/guides/intro/', '/guides/intro.md', '/guides/', '/guides.md'],
	])('serves pages, landing pages and their twins under the root %s', (root, page, twin, landing, landingTwin) => {
		const docs = defineDocs({ ...base, root });

		expect(docs.root).toBe(root);
		expect(docs.urls.page({ slug: 'guides/intro' })).toBe(page);
		expect(docs.urls.markdownTwin({ slug: 'guides/intro' })).toBe(twin);
		expect(docs.urls.page({ slug: 'guides/index' })).toBe(landing);
		expect(docs.urls.markdownTwin({ slug: 'guides/index' })).toBe(landingTwin);
		expect(docs.nav([entry('guides/index', 'Guides'), entry('guides/intro', 'Intro')]).sections[0]).toMatchObject({
			landing: { href: landing },
			items: [{ href: page }],
		});
	});

	it.each([
		['', '/'],
		['.', '/'],
		['./', '/'],
		['/', '/'],
		['//', '/'],
		['docs', '/docs'],
		['/docs', '/docs'],
		['docs/', '/docs'],
		['./docs/', '/docs'],
		['//docs//', '/docs'],
		['team//wiki/./', '/team/wiki'],
	])('normalizes the root %j to the Site Path %s', (root, normalized) => {
		const docs = defineDocs({ ...base, root });

		expect(docs.root).toBe(normalized);
		expect(docs.urls.page({ slug: 'guides/intro' })).toBe(`${normalized === '/' ? '' : normalized}/guides/intro/`);
	});

	it('keeps llms.txt, the search index, the not-found twin and the sitemap at the site root whatever the root', () => {
		for (const root of ['/docs', '/wiki', '/']) {
			const { urls, sitemap } = defineDocs({ ...base, root });

			expect([urls.llmsTxt(), urls.notFoundTwin(), urls.searchIndex(), sitemap.extraUrls]).toEqual([
				'/llms.txt',
				'/404.md',
				'/search-index.json',
				['/llms.txt'],
			]);
		}
	});

	it('puts the pages of a root under the app basePath', () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo');
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test');
		const { urls } = defineDocs({ ...base, root: '/' });

		expect(urls.href(urls.page({ slug: 'guides/intro' }))).toBe('/repo/guides/intro/');
		expect(urls.absolute(urls.markdownTwin({ slug: 'guides/intro' })!)).toBe('https://x.test/repo/guides/intro.md');
	});

	it('keeps the collection under content/docs whatever the root', () => {
		const docs = defineDocs({ ...base, root: '/wiki' });

		expect(docs.collections.docs!.contentDir).toBe('content/docs');
	});

	it('builds the sidebar from the entries in their order, grouped by section, once per entries array', () => {
		const docs = defineDocs({
			...base,
			sections: { reference: { title: 'Reference' }, guides: { title: 'Guides' } },
		});
		const entries = [entry('guides/intro', 'Intro'), entry('extras/faq', 'FAQ'), entry('reference/cli', 'CLI')];

		expect(docs.nav(entries).sections.map(({ id, title, items }) => [id, title, items.map((i) => i.href)])).toEqual(
			[
				['reference', 'Reference', ['/docs/reference/cli/']],
				['guides', 'Guides', ['/docs/guides/intro/']],
				['extras', 'extras', ['/docs/extras/faq/']],
			],
		);
		expect(docs.nav(entries)).toBe(docs.nav(entries));
	});

	it('joins the app baseUrl and a Site Path into an absolute URL, and keeps an absolute URL', () => {
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test/');
		const { urls } = defineDocs(base);
		expect(urls.absolute('/docs/a')).toBe('https://x.test/docs/a');
		expect(urls.absolute('/')).toBe('https://x.test/');
		expect(urls.absolute('https://cdn.test/og.png')).toBe('https://cdn.test/og.png');
	});

	it('puts every link and absolute URL under the app basePath, and keeps Site Paths and external URLs as they are', () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo');
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test');
		const { urls, sitemap } = defineDocs(base);

		expect(urls.page({ slug: 'guides/intro' })).toBe('/docs/guides/intro/');
		expect(sitemap.extraUrls).toEqual(['/llms.txt']);
		expect(urls.href(urls.page({ slug: 'guides/intro' }))).toBe('/repo/docs/guides/intro/');
		expect(urls.href('/')).toBe('/repo/');
		expect(urls.href('https://github.com/ecopages')).toBe('https://github.com/ecopages');
		expect(urls.absolute('/llms.txt')).toBe('https://x.test/repo/llms.txt');
		expect(urls.searchIndex()).toBe('/repo/search-index.json');
	});

	it('resolves the versions feature per minor unless it says per major', () => {
		expect(defineDocs({ ...base, features: { versions: true } }).features.versions).toEqual({ per: 'minor' });
		expect(defineDocs({ ...base, features: { versions: { per: 'major' } } }).features.versions).toEqual({
			per: 'major',
		});
	});

	describe('with the versions feature on', () => {
		const versioned = { ...base, features: { versions: true } } satisfies DefineDocsOptions;

		it('on a snapshot, points the canonical URL to the page at the site basePath', () => {
			vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo/0.10');
			vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test');
			const { urls } = defineDocs(versioned);

			expect(urls.buildVersion()).toEqual({ kind: 'snapshot', id: '0.10', siteBasePath: '/repo' });
			expect(urls.canonical('/docs/core/routing')).toBe(`https://x.test/repo/docs/core/routing/`);
			expect(urls.canonical('/docs/core/routing/')).toBe(`https://x.test/repo/docs/core/routing/`);
			expect(urls.versionsManifest()).toBe('/repo/versions.json');
			expect(urls.href(urls.page({ slug: 'core/routing' }))).toBe(`/repo/0.10/docs/core/routing/`);
			expect(urls.searchIndex()).toBe('/repo/0.10/search-index.json');
		});

		it('on the current docs, keeps the canonical URL on the page itself', () => {
			vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo');
			vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test');
			const { urls } = defineDocs(versioned);

			expect(urls.buildVersion()).toEqual({ kind: 'current', siteBasePath: '/repo' });
			expect(urls.canonical('/docs/core/routing')).toBe(`https://x.test/repo/docs/core/routing/`);
			expect(urls.versionsManifest()).toBe('/repo/versions.json');
		});
	});

	it('reads no basePath before createApp() finalized the app config', () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', undefined);
		expect(() => defineDocs({ ...base, features: { versions: true } }).urls.buildVersion()).toThrow(
			'getBasePath() was called before createApp()',
		);
	});

	it('with the versions feature off, reads a basePath ending in a version as the current docs', () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/0.10');
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test');
		const { urls } = defineDocs(base);

		expect(urls.buildVersion().kind).toBe('current');
		expect(urls.canonical('/docs/a')).toBe('https://x.test/0.10/docs/a/');
	});

	it('rejects a link that is neither a Site Path nor an absolute URL', () => {
		const { urls } = defineDocs(base);
		expect(() => urls.href('docs/a')).toThrow(TypeError);
		expect(() => urls.href('//cdn.test/a')).toThrow(TypeError);
	});

	it('gives the site identity, with no header or social links when the options leave them out', () => {
		expect(defineDocs(base).site).toEqual({ ...base.site, nav: [], social: [], agenticSiteType: 'content' });
		const site = {
			title: 'Example',
			description: 'An example product.',
			logo: { light: '/logo-light.svg', dark: '/logo-dark.svg', alt: 'Example', replacesTitle: true },
			nav: [{ label: 'Docs', href: '/docs/guides/intro' }],
			social: [{ label: 'GitHub', href: 'https://github.com/ecopages', icon: 'github' as const }],
			favicon: { light: '/favicon-dark.svg', dark: '/favicon-light.svg' },
			appleTouchIcon: '/apple-touch-icon.png',
			manifest: '/site.webmanifest',
			image: '/og.png',
			agenticSiteType: false as const,
			organization: { name: 'Example Inc.', url: '/', sameAs: ['https://github.com/ecopages'] },
			trust: { about: '/about', privacy: 'https://example.test/privacy' },
		};
		expect(defineDocs({ ...base, site }).site).toEqual({
			...site,
			nav: [{ label: 'Docs', href: '/docs/guides/intro/' }],
			trust: { about: '/about/', privacy: 'https://example.test/privacy' },
		});
	});

	it('keeps an organization address, telephone and contact point as the site gives them', () => {
		const organization = {
			name: 'Example Inc.',
			url: '/',
			email: 'hello@example.test',
			telephone: '+1 555 0100',
			address: {
				streetAddress: '1 Main St',
				addressLocality: 'Springfield',
				postalCode: '12345',
				addressCountry: 'US',
			},
			contactPoint: { contactType: 'customer support', email: 'support@example.test' },
		};

		expect(defineDocs({ ...base, site: { ...base.site, organization } }).site.organization).toEqual(organization);
	});

	it('spells a root-relative config link to a Page as the Page is addressed, and keeps a file or an absolute URL', () => {
		const { site } = defineDocs({
			...base,
			site: {
				...base.site,
				nav: [
					{ label: 'Themes', href: '/themes' },
					{ label: 'Guide', href: '/docs/guide?tab=1#top' },
					{ label: 'Home', href: '/' },
					{ label: 'Index', href: '/llms.txt' },
					{ label: 'GitHub', href: 'https://github.com/ecopages' },
				],
				organization: { name: 'Example Inc.', url: '/company' },
				trust: { contact: '/contact/', terms: '/terms.html' },
			},
		});

		expect(site.nav.map((link) => link.href)).toEqual([
			'/themes/',
			'/docs/guide/?tab=1#top',
			'/',
			'/llms.txt',
			'https://github.com/ecopages',
		]);
		expect(site.organization?.url).toBe('/company/');
		expect(site.trust).toEqual({ contact: '/contact/', terms: '/terms.html' });
	});
});

describe('labels', () => {
	it("are the kit's wording by default, with the site's labels over it", () => {
		expect(defineDocs(base).labels).toEqual(DEFAULT_DOCS_LABELS);
		expect(defineDocs({ ...base, labels: { docs: 'Wiki' } }).labels).toEqual({
			...DEFAULT_DOCS_LABELS,
			docs: 'Wiki',
		});
	});
});

describe('colorScheme', () => {
	it('is empty unless the site gives options, which it keeps', () => {
		expect(defineDocs(base).colorScheme).toEqual({});
		const colorScheme = { storageKey: 'k', classes: false as const, attribute: 'data-theme', queryKey: 'theme' };
		expect(defineDocs({ ...base, colorScheme }).colorScheme).toEqual(colorScheme);
	});
});

describe('badges', () => {
	it('has the kit badges by default, which the site replaces, removes and adds to', () => {
		expect(defineDocs(base).badges).toEqual({
			experimental: { label: 'Experimental', tone: 'warning', kit: true },
			deprecated: { label: 'Deprecated', tone: 'danger', kit: true },
		});

		const docs = defineDocs({
			...base,
			badges: { experimental: { label: 'Beta' }, deprecated: false, new: { label: 'New', tone: 'success' } },
		});

		expect(docs.badges).toEqual({
			experimental: { label: 'Beta', kit: false },
			new: { label: 'New', tone: 'success', kit: false },
		});
	});

	it('looks a badge up by key, with nothing for an unset key or one no badge has', () => {
		const docs = defineDocs({ ...base, badges: { deprecated: false, new: { label: 'New' } } });

		expect(docs.badge('new')).toEqual({ label: 'New', kit: false });
		expect(docs.badge('deprecated')).toBeUndefined();
		expect(docs.badge('toString')).toBeUndefined();
		expect(docs.badge(undefined)).toBeUndefined();
	});

	it('accepts a frontmatter badge the site defines and fails the build on any other', async () => {
		const docs = defineDocs({ ...base, badges: { deprecated: false, new: { label: 'New' } } });
		const validate = (input: unknown) => docs.collections.docs!.schema!['~standard'].validate(input);

		expect(await validate({ title: 'A', badge: 'new' })).toEqual({ value: { title: 'A', badge: 'new' } });
		expect((await validate({ title: 'A', badge: 'deprecated' })).issues?.[0]?.message).toBe(
			'badge must name a badge the site defines: experimental, new.',
		);
	});

	it('checks the badge against the site badges when the site adds frontmatter fields', async () => {
		const docs = defineDocs({ ...base, collection: { schema: z.object({ owner: z.string() }) } });
		const result = await docs.collections.docs!.schema!['~standard'].validate({
			title: 'A',
			owner: 'me',
			badge: 'beta',
		});

		expect(result.issues?.map((issue) => issue.path)).toEqual([['badge']]);
	});
});

describe('defineDocs options', () => {
	it.each(['/wiki/..', '../docs', '/wiki?x=1', '/wiki#top', 'https://x.test/docs', 'mailto:a', 7])(
		'rejects the root %j, which cannot be a docs path',
		(root) => {
			expect(() => defineDocs({ ...base, root } as DefineDocsOptions)).toThrow(
				'defineDocs(): root must be a path such as "/docs" or "/"',
			);
		},
	);

	it.each([
		[{ ...base, feature: {} }, 'options.feature is not an option'],
		[{ ...base, features: { mermiad: true } }, 'features.mermiad is not an option'],
		[{ ...base, features: { markdownTwin: 'yes' } }, 'features.markdownTwin must be a boolean'],
		[{ ...base, features: { headingAnchors: 'off' } }, 'features.headingAnchors must be a boolean'],
		[{ ...base, features: { llmsTxt: { title: '' } } }, 'features.llmsTxt.title must be a non-empty string'],
		[
			{ ...base, features: { search: { groupBy: 'title' } } },
			'features.search.groupBy must be one of: page, section',
		],
		[{ ...base, labels: { breadcrumb: 'Wiki' } }, 'labels.breadcrumb is not an option'],
		[{ ...base, labels: { docs: '' } }, 'labels.docs must be a non-empty string'],
		[{ ...base, site: { title: 'E' } }, 'site.description must be a non-empty string'],
		[{ ...base, site: { ...base.site, favicon: { light: '/l.svg' } } }, 'site.favicon.dark must be a Site Path'],
		[{ ...base, site: { ...base.site, image: 'og.png' } }, 'site.image must be a Site Path'],
		[
			{ ...base, site: { title: 'E', description: 'D', origin: 'https://docs.example.test' } },
			'site.origin is not an option',
		],
		[{ ...base, site: {} }, 'site.title must be a non-empty string'],
		[
			{ ...base, site: { title: 'E', description: 'D', logo: { src: 'logo.svg' } } },
			'site.logo.src must be a Site Path',
		],
		[
			{ ...base, site: { title: 'E', description: 'D', logo: { light: '/l.svg' } } },
			'site.logo.dark must be a Site Path',
		],
		[
			{
				...base,
				site: { title: 'E', description: 'D', logo: { src: '/a.svg', light: '/l.svg', dark: '/d.svg' } },
			},
			'site.logo takes either src or light and dark',
		],
		[
			{ ...base, site: { title: 'E', description: 'D', nav: [{ label: 'Docs', href: 'docs' }] } },
			'site.nav[0].href must be a Site Path',
		],
		[
			{ ...base, site: { title: 'E', description: 'D', social: [{ label: 'GH', href: '/gh', icon: 'github' }] } },
			'site.social[0].href must be an absolute http(s) URL',
		],
		[
			{
				...base,
				site: {
					title: 'E',
					description: 'D',
					social: [{ label: 'GH', href: 'https://x.test', icon: 'myspace' }],
				},
			},
			'site.social[0].icon must be one of: github',
		],
		[{ ...base, mdx: { remarkPlugins: [] } }, 'options.mdx is not an option'],
		[{ ...base, badges: { beta: {} } }, 'badges.beta.label must be a non-empty string'],
		[
			{ ...base, site: { title: 'E', description: 'D', nav: [{ label: 'D', href: '/d', hideBelow: 'xl' }] } },
			'site.nav[0].hideBelow must be one of: sm, md, lg',
		],
		[
			{ ...base, site: { title: 'E', description: 'D', nav: [{ label: 'D', href: '/d', target: 'new' }] } },
			'site.nav[0].target must be one of: _self, _blank, _parent, _top',
		],
		[{ ...base, colorScheme: { storage: 'x' } }, 'colorScheme.storage is not an option'],
		[{ ...base, colorScheme: { queryKey: '' } }, 'colorScheme.queryKey must be a non-empty string'],
		[{ ...base, colorScheme: { classes: { dark: 'd' } } }, 'colorScheme.classes.light must be a non-empty string'],
		[
			{ ...base, badges: { beta: { label: 'Beta', tone: 'red' } } },
			'badges.beta.tone must be one of: neutral, info, success, warning, danger.',
		],
		[{ ...base, badges: { beta: { label: 'Beta', colour: 'red' } } }, 'badges.beta.colour is not an option'],
		[
			{ ...base, features: { llmsTxt: { title: 'T', preamble: '## Read' } } },
			'features.llmsTxt.preamble is not an option',
		],
		[
			{ ...base, features: { llmsTxt: { title: 'T', preambleFile: '/abs/preamble.md' } } },
			'features.llmsTxt.preambleFile must be a path relative to the app srcDir',
		],
		[{ ...base, sections: { guides: {} } }, 'sections.guides.title must be a string'],
		[{ ...base, features: { notFoundTwin: 'yes' } }, 'features.notFoundTwin must be a boolean'],
		[{ ...base, features: { homeTwin: 'yes' } }, 'features.homeTwin must be a boolean'],
		[{ ...base, features: { versions: { per: 'patch' } } }, 'features.versions.per must be one of: minor, major'],
		[{ ...base, features: { versions: { current: '0.12' } } }, 'features.versions.current is not an option'],
		[
			{ ...base, features: { agentSkills: { skills: [] } } },
			'features.agentSkills.skills must be a non-empty array',
		],
		[
			{ ...base, features: { agentSkills: { skills: ['/abs/skill'] } } },
			'features.agentSkills.skills[0] must be a folder relative to the app srcDir',
		],
		[
			{ ...base, site: { ...base.site, agenticSiteType: 'blog' } },
			'site.agenticSiteType must be false or one of: content, business, app, store',
		],
		[{ ...base, site: { ...base.site, organization: { url: '/' } } }, 'site.organization.name must be a non-empty'],
		[
			{ ...base, site: { ...base.site, organization: { name: 'E', url: '/', sameAs: ['/gh'] } } },
			'site.organization.sameAs[0] must be an absolute http(s) URL',
		],
		[
			{ ...base, site: { ...base.site, organization: { name: 'E', url: '/', address: { street: 'x' } } } },
			'site.organization.address.street is not an option',
		],
		[
			{ ...base, site: { ...base.site, organization: { name: 'E', url: '/', address: {} } } },
			'site.organization.address must set at least one field',
		],
		[
			{
				...base,
				site: { ...base.site, organization: { name: 'E', url: '/', address: { streetAddress: undefined } } },
			},
			'site.organization.address must set at least one field',
		],
		[
			{ ...base, site: { ...base.site, organization: { name: 'E', url: '/', address: { postalCode: 1 } } } },
			'site.organization.address.postalCode must be a string',
		],
		[
			{
				...base,
				site: { ...base.site, organization: { name: 'E', url: '/', contactPoint: { contactType: 'support' } } },
			},
			'site.organization.contactPoint must set an email or a telephone',
		],
		[
			{
				...base,
				site: { ...base.site, organization: { name: 'E', url: '/', contactPoint: { email: 'a@b.test' } } },
			},
			'site.organization.contactPoint.contactType must be a non-empty string',
		],
		[{ ...base, site: { ...base.site, trust: { privacy: 'privacy' } } }, 'site.trust.privacy must be a Site Path'],
		[{ ...base, site: { ...base.site, trust: { imprint: '/imprint' } } }, 'site.trust.imprint is not an option'],
		[{ ...base, collection: { schema: {} } }, 'collection.schema must be a Standard Schema'],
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
