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
			{ label: 'Guides overview', href: '/docs/guides', badge: 'experimental' },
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
	it("carries each entry's badge to its item, and the page's badge to its crumb", () => {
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
		expect(buildDocsCrumbs(built, '/docs/guides/a').at(-1)).toEqual({
			label: 'A',
			href: '/docs/guides/a',
			badge: 'experimental',
		});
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
