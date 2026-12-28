import { describe, expect, it, vi } from 'vitest';
import { findAdjacentNavItems, flattenDocsNav } from './adjacent-nav.ts';
import { breadcrumbListJsonLd, buildDocsCrumbs, buildDocsNav, type DocsNav } from './docs-nav.ts';

const nav: DocsNav = {
	sections: [
		{
			id: 'getting-started',
			title: 'Getting started',
			items: [{ title: 'Introduction', href: '/docs/getting-started/introduction' }],
		},
		{
			id: 'guides',
			title: 'Guides',
			items: [
				{ title: 'Writing', href: '/docs/guides/writing' },
				{ title: 'Deploying', href: '/docs/guides/deploying' },
			],
		},
	],
};

describe('section landing pages', () => {
	const landingNav = buildDocsNav(
		[
			{ slug: 'start/a', segments: ['start', 'a'], title: 'A' },
			{ slug: 'guides/writing', segments: ['guides', 'writing'], title: 'Writing' },
			{ slug: 'guides', segments: ['guides'], title: 'Guides overview', badge: 'experimental' },
			{ slug: 'guides/deploying', segments: ['guides', 'deploying'], title: 'Deploying' },
		],
		{
			sections: { start: { title: 'Start' }, guides: { title: 'Guides' } },
			href: (entry) => `/docs/${entry.slug}`,
			isLanding: (entry) => entry.segments.length === 1,
		},
	);

	it('holds the landing page apart from the pages it lists', () => {
		expect(landingNav.sections[1]).toMatchObject({
			id: 'guides',
			landing: { title: 'Guides overview', href: '/docs/guides', badge: 'experimental' },
			items: [
				{ title: 'Writing', href: '/docs/guides/writing' },
				{ title: 'Deploying', href: '/docs/guides/deploying' },
			],
		});
		expect(landingNav.sections[0]).not.toHaveProperty('landing');
	});

	it('links the section crumb to the landing page, and ends the landing page trail at its section', () => {
		expect(buildDocsCrumbs(landingNav, '/docs/guides/deploying')).toEqual([
			{ label: 'Docs', href: '/docs/start/a' },
			{ label: 'Guides', href: '/docs/guides' },
			{ label: 'Deploying', href: '/docs/guides/deploying' },
		]);
		expect(buildDocsCrumbs(landingNav, '/docs/guides')).toEqual([
			{ label: 'Docs', href: '/docs/start/a' },
			{ label: 'Guides overview', href: '/docs/guides' },
		]);
	});

	it('puts the landing page before its section pages in the previous and next order', () => {
		expect(flattenDocsNav(landingNav).map((item) => item.href)).toEqual([
			'/docs/start/a',
			'/docs/guides',
			'/docs/guides/writing',
			'/docs/guides/deploying',
		]);
		expect(findAdjacentNavItems(landingNav, '/docs/guides')).toMatchObject({
			prev: { href: '/docs/start/a' },
			next: { href: '/docs/guides/writing' },
		});
	});
});

describe('buildDocsNav', () => {
	it("carries each entry's badge to its item", () => {
		const built = buildDocsNav(
			[
				{ slug: 'guides/a', segments: ['guides', 'a'], title: 'A', badge: 'experimental' },
				{ slug: 'guides/b', segments: ['guides', 'b'], title: 'B' },
			],
			{ sections: { guides: { title: 'Guides' } }, href: (entry) => `/docs/${entry.slug}` },
		);

		expect(built.sections[0]!.items).toEqual([
			{ title: 'A', href: '/docs/guides/a', badge: 'experimental' },
			{ title: 'B', href: '/docs/guides/b' },
		]);
	});

	it('groups by the section an entry names, in declared order, with each section icon and the hrefs given', () => {
		const entries = [
			{ slug: 'a', segments: ['a'], title: 'A', description: 'First', area: 'run' },
			{ slug: 'b', segments: ['b'], title: 'B', area: 'build' },
			{ slug: 'c', segments: ['c'], title: 'C', area: 'other' },
		];
		const built = buildDocsNav(entries, {
			sections: { build: { title: 'Build', icon: 'B-icon' }, run: { title: 'Run' } },
			sectionOf: (entry) => entry.area,
			href: (entry) => `/dev/${entry.slug}`,
		});

		expect(built.sections).toEqual([
			{ id: 'build', title: 'Build', icon: 'B-icon', items: [{ title: 'B', href: '/dev/b' }] },
			{ id: 'run', title: 'Run', icon: undefined, items: [{ title: 'A', href: '/dev/a', description: 'First' }] },
			{ id: 'other', title: 'other', icon: undefined, items: [{ title: 'C', href: '/dev/c' }] },
		]);
	});
});

describe('buildDocsCrumbs', () => {
	it('links Docs to the first page of the set, the section to its first page, and ends at the page', () => {
		expect(buildDocsCrumbs(nav, '/docs/guides/deploying')).toEqual([
			{ label: 'Docs', href: '/docs/getting-started/introduction' },
			{ label: 'Guides', href: '/docs/guides/writing' },
			{ label: 'Deploying', href: '/docs/guides/deploying' },
		]);
	});

	it('prepends the home crumb when asked', () => {
		const crumbs = buildDocsCrumbs(nav, '/docs/guides/writing', { home: { label: 'Home', href: '/' } });

		expect(crumbs[0]).toEqual({ label: 'Home', href: '/' });
		expect(crumbs).toHaveLength(4);
	});

	it('returns no trail for a page outside the nav', () => {
		expect(buildDocsCrumbs(nav, '/docs/guides/missing')).toEqual([]);
		expect(buildDocsCrumbs(nav, undefined)).toEqual([]);
	});
});

describe('nested child pages', () => {
	/**
	 * Child entries appear before their parent here, as happens when `compareBySection` sorts by a local `order`
	 * smaller than the parent's.
	 */
	const nestedNav = buildDocsNav(
		[
			{ slug: 'integrations/overview', segments: ['integrations', 'overview'], title: 'Overview' },
			{
				slug: 'integrations/react/router',
				segments: ['integrations', 'react', 'router'],
				title: 'Router',
				description: 'Client routing.',
			},
			{
				slug: 'integrations/react/server-components',
				segments: ['integrations', 'react', 'server-components'],
				title: 'Server components',
				badge: 'experimental',
			},
			{
				slug: 'integrations/react/index',
				segments: ['integrations', 'react', 'index'],
				title: 'React',
				description: 'Use React 19.',
			},
			{ slug: 'integrations/solid/index', segments: ['integrations', 'solid', 'index'], title: 'Solid' },
			{ slug: 'integrations/lit', segments: ['integrations', 'lit'], title: 'Lit' },
		],
		{
			sections: { integrations: { title: 'Integrations' } },
			href: (entry) =>
				entry.segments.length === 3 && entry.segments[2] === 'index'
					? `/docs/${entry.segments[0]}/${entry.segments[1]}/`
					: `/docs/${entry.slug}/`,
		},
	);

	it('nests sibling group entries under <section>/<group>/index in parent order and omits children when empty', () => {
		expect(nestedNav.sections[0]!.items).toEqual([
			{ title: 'Overview', href: '/docs/integrations/overview/' },
			{
				title: 'React',
				href: '/docs/integrations/react/',
				description: 'Use React 19.',
				children: [
					{ title: 'Router', href: '/docs/integrations/react/router/', description: 'Client routing.' },
					{
						title: 'Server components',
						href: '/docs/integrations/react/server-components/',
						badge: 'experimental',
					},
				],
			},
			{ title: 'Solid', href: '/docs/integrations/solid/' },
			{ title: 'Lit', href: '/docs/integrations/lit/' },
		]);
		expect(nestedNav.sections[0]!.items[2]).not.toHaveProperty('children');
	});

	it('includes the parent crumb for an active child page and keeps the 3-step trail for the parent', () => {
		expect(buildDocsCrumbs(nestedNav, '/docs/integrations/react/')).toEqual([
			{ label: 'Docs', href: '/docs/integrations/overview/' },
			{ label: 'Integrations', href: '/docs/integrations/overview/' },
			{ label: 'React', href: '/docs/integrations/react/' },
		]);
		expect(
			buildDocsCrumbs(nestedNav, '/docs/integrations/react/server-components/', {
				home: { label: 'Home', href: '/' },
			}),
		).toEqual([
			{ label: 'Home', href: '/' },
			{ label: 'Docs', href: '/docs/integrations/overview/' },
			{ label: 'Integrations', href: '/docs/integrations/overview/' },
			{ label: 'React', href: '/docs/integrations/react/' },
			{ label: 'Server components', href: '/docs/integrations/react/server-components/' },
		]);
	});

	it('flattens and steps through parent and child pages in sidebar order', () => {
		expect(flattenDocsNav(nestedNav).map((item) => item.href)).toEqual([
			'/docs/integrations/overview/',
			'/docs/integrations/react/',
			'/docs/integrations/react/router/',
			'/docs/integrations/react/server-components/',
			'/docs/integrations/solid/',
			'/docs/integrations/lit/',
		]);
		expect(findAdjacentNavItems(nestedNav, '/docs/integrations/react/server-components/')).toMatchObject({
			prev: { href: '/docs/integrations/react/router/' },
			next: { href: '/docs/integrations/solid/' },
		});
	});

	it('rejects entries nested deeper than one sub-level with a clear error', () => {
		expect(() =>
			buildDocsNav(
				[
					{
						slug: 'integrations/react/server/deep',
						segments: ['integrations', 'react', 'server', 'deep'],
						title: 'Deep',
					},
				],
				{ sections: { integrations: { title: 'Integrations' } }, href: (entry) => `/docs/${entry.slug}/` },
			),
		).toThrow('The docs entry "integrations/react/server/deep" is nested too deeply');
	});

	it('rejects a nested child without a sibling <section>/<group>/index parent page', () => {
		expect(() =>
			buildDocsNav(
				[
					{
						slug: 'integrations/react/server-components',
						segments: ['integrations', 'react', 'server-components'],
						title: 'Server components',
					},
				],
				{ sections: { integrations: { title: 'Integrations' } }, href: (entry) => `/docs/${entry.slug}/` },
			),
		).toThrow('The docs entry "integrations/react/server-components" has no parent page');
	});

	it('rejects a flat page and a group index that map to the same path', () => {
		expect(() =>
			buildDocsNav(
				[
					{ slug: 'integrations/react', segments: ['integrations', 'react'], title: 'React flat' },
					{ slug: 'integrations/react/index', segments: ['integrations', 'react', 'index'], title: 'React' },
				],
				{ sections: { integrations: { title: 'Integrations' } }, href: (entry) => `/docs/${entry.slug}/` },
			),
		).toThrow('Both "integrations/react" and "integrations/react/index" map to the same page path');
	});

	it('keys groups by their full folder path when sectionOf groups different top-level folders together', () => {
		const entries = [
			{ slug: 'a/react/index', segments: ['a', 'react', 'index'], title: 'React A', area: 'shared' },
			{ slug: 'a/react/router', segments: ['a', 'react', 'router'], title: 'Router A', area: 'shared' },
			{ slug: 'b/react', segments: ['b', 'react'], title: 'React B', area: 'shared' },
		];
		const built = buildDocsNav(entries, {
			sections: { shared: { title: 'Shared' } },
			sectionOf: (entry) => entry.area,
			href: (entry) => `/docs/${entry.slug}/`,
		});

		expect(built.sections[0]!.items).toEqual([
			{
				title: 'React A',
				href: '/docs/a/react/index/',
				children: [{ title: 'Router A', href: '/docs/a/react/router/' }],
			},
			{ title: 'React B', href: '/docs/b/react/' },
		]);

		expect(() =>
			buildDocsNav(
				[
					{ slug: 'a/react/index', segments: ['a', 'react', 'index'], title: 'React A', area: 'shared' },
					{ slug: 'b/react/child', segments: ['b', 'react', 'child'], title: 'Child B', area: 'shared' },
				],
				{
					sections: { shared: { title: 'Shared' } },
					sectionOf: (entry) => entry.area,
					href: (entry) => `/docs/${entry.slug}/`,
				},
			),
		).toThrow('add "b/react/index.mdx" to create its parent page, or move it directly under "b/"');
	});
});

describe('breadcrumbListJsonLd', () => {
	it('lists every crumb in order as a schema.org ListItem with an absolute URL', () => {
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://x.test');
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo');
		const crumbs = buildDocsCrumbs(nav, '/docs/guides/deploying');

		expect(breadcrumbListJsonLd(crumbs)).toEqual({
			'@context': 'https://schema.org',
			'@type': 'BreadcrumbList',
			itemListElement: [
				{
					'@type': 'ListItem',
					position: 1,
					name: 'Docs',
					item: 'https://x.test/repo/docs/getting-started/introduction',
				},
				{ '@type': 'ListItem', position: 2, name: 'Guides', item: 'https://x.test/repo/docs/guides/writing' },
				{
					'@type': 'ListItem',
					position: 3,
					name: 'Deploying',
					item: 'https://x.test/repo/docs/guides/deploying',
				},
			],
		});
	});
});
