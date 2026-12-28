import { describe, expect, it } from 'vitest';
import { findAdjacentNavItems, flattenDocsNav } from './adjacent-nav.ts';

const nav = {
	sections: [
		{
			items: [
				{ href: '/docs/a/one', title: 'One' },
				{ href: '/docs/a/two', title: 'Two' },
			],
		},
		{ items: [{ href: '/docs/b/three', title: 'Three' }] },
	],
};

const nestedNav = {
	sections: [
		{
			landing: { href: '/docs/integrations', title: 'Integrations' },
			items: [
				{ href: '/docs/integrations/overview', title: 'Overview' },
				{
					href: '/docs/integrations/react',
					title: 'React',
					children: [
						{ href: '/docs/integrations/react/router', title: 'Router' },
						{ href: '/docs/integrations/react/server-components', title: 'Server components' },
					],
				},
				{ href: '/docs/integrations/solid', title: 'Solid' },
			],
		},
	],
};

describe('flattenDocsNav', () => {
	it('lists pages in sidebar order across sections', () => {
		expect(flattenDocsNav(nav).map((page) => page.title)).toEqual(['One', 'Two', 'Three']);
	});

	it('places nested children right after their parent page in sidebar order', () => {
		expect(flattenDocsNav(nestedNav).map((page) => page.href)).toEqual([
			'/docs/integrations',
			'/docs/integrations/overview',
			'/docs/integrations/react',
			'/docs/integrations/react/router',
			'/docs/integrations/react/server-components',
			'/docs/integrations/solid',
		]);
	});
});

describe('findAdjacentNavItems', () => {
	it('returns the neighbours of a middle page, across a section boundary', () => {
		const adjacent = findAdjacentNavItems(nav, '/docs/a/two');

		expect(adjacent?.prev?.href).toBe('/docs/a/one');
		expect(adjacent?.next?.href).toBe('/docs/b/three');
	});

	it('steps from a parent page into its children and out to the next sibling', () => {
		expect(findAdjacentNavItems(nestedNav, '/docs/integrations/react')).toMatchObject({
			prev: { href: '/docs/integrations/overview' },
			next: { href: '/docs/integrations/react/router' },
		});
		expect(findAdjacentNavItems(nestedNav, '/docs/integrations/react/router')).toMatchObject({
			prev: { href: '/docs/integrations/react' },
			next: { href: '/docs/integrations/react/server-components' },
		});
		expect(findAdjacentNavItems(nestedNav, '/docs/integrations/react/server-components')).toMatchObject({
			prev: { href: '/docs/integrations/react/router' },
			next: { href: '/docs/integrations/solid' },
		});
		expect(findAdjacentNavItems(nestedNav, '/docs/integrations/solid')).toMatchObject({
			prev: { href: '/docs/integrations/react/server-components' },
			next: null,
		});
	});

	it('has no previous link on the first page and no next link on the last', () => {
		expect(findAdjacentNavItems(nav, '/docs/a/one')?.prev).toBeNull();
		expect(findAdjacentNavItems(nav, '/docs/b/three')?.next).toBeNull();
	});

	it('returns null for a page that is not in the nav', () => {
		expect(findAdjacentNavItems(nav, '/docs/missing')).toBeNull();
	});
});
