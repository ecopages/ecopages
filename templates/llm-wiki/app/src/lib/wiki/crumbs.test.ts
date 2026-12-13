import '@ecopages/radiant/server/install-ssr-runtime';
import { docsLayoutCrumbs } from '@ecopages/docs-kit/layouts';
import { expect, test } from 'vitest';
import { docs } from '@/docs.config';
import { WIKI_LAYOUT_OPTIONS } from '@/layouts/wiki-layout-options';

const entry = (slug: string, title: string) => ({ slug, segments: slug.split('/'), title });

test('a wiki page trail starts at the catalog, then the wiki, its category and the page', () => {
	const nav = docs.nav([entry('concept/wiki-structure', 'Wiki structure'), entry('app/demo', 'LLM Wiki Demo')]);

	expect(docsLayoutCrumbs(docs, { ...WIKI_LAYOUT_OPTIONS, nav }, '/wiki/app/demo/')).toEqual([
		{ label: 'Home', href: '/' },
		{ label: 'Wiki', href: '/wiki/concept/wiki-structure/' },
		{ label: 'App', href: '/wiki/app/demo/' },
		{ label: 'LLM Wiki Demo', href: '/wiki/app/demo/' },
	]);
});
