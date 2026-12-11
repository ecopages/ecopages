import { entries } from 'ecopages:content/wiki';
import { buildDocsNav, type DocsCrumb, type DocsNav } from '@ecopages/docs-kit/components';
import { docs } from '@/docs.config';
import { categoryFromSlug, compareWikiEntries, WIKI_ROOT, type WikiContentEntry } from '@/content/wiki';

/** The wiki pages in sidebar order. */
export const wikiEntries: readonly WikiContentEntry[] = [...entries]
	.map((entry) => entry as WikiContentEntry)
	.sort(compareWikiEntries);

/** The Site Path of a wiki page. */
export function wikiPagePath(slug: string): string {
	return `${WIKI_ROOT}/${slug}`;
}

/**
 * The wiki sidebar: one section per category, in `docs.sections` order, each page described by its `summary`.
 *
 * @remarks
 * Built with the kit's `buildDocsNav()` rather than `docs.nav()`, which links pages under `/docs`.
 */
export const wikiNav: DocsNav = buildDocsNav(
	wikiEntries.map((entry) => ({ ...entry, description: entry.summary })),
	{
		sections: docs.sections,
		sectionOf: (entry) => categoryFromSlug(entry.slug),
		href: (entry) => wikiPagePath(entry.slug),
	},
);

const WIKI_CRUMB: DocsCrumb = { label: 'Wiki', href: '/' };

/**
 * The breadcrumb trail of the wiki page at `currentPath`: Wiki (the catalog), the category, which links to its first
 * page, then the page. Any other path has none.
 */
export function wikiCrumbs(currentPath: string | undefined): DocsCrumb[] {
	for (const section of wikiNav.sections) {
		const page = section.items.find((item) => item.href === currentPath);
		if (page) {
			return [
				WIKI_CRUMB,
				{ label: section.title, href: section.items[0]!.href },
				{ label: page.title, href: page.href },
			];
		}
	}
	return [];
}
