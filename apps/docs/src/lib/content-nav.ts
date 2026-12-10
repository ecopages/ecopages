import { entries } from 'ecopages:content/docs';
import { buildDocsCrumbs, type DocsCrumb, type DocsNav, type DocsNavItem } from '@ecopages/docs-kit/components';
import { docs } from '@/docs.config';
import { compareDocsEntries, DOCS_SECTION_CONFIG, DOCS_SECTION_ORDER, type DocsContentEntry } from '@/content/docs';

const itemsBySection = new Map<string, DocsNavItem[]>();

for (const entry of [...entries].sort((a, b) => compareDocsEntries(a as DocsContentEntry, b as DocsContentEntry))) {
	const sectionId = entry.segments[0]!;
	itemsBySection.set(sectionId, [
		...(itemsBySection.get(sectionId) ?? []),
		{ title: entry.title, href: docs.urls.page(entry) },
	]);
}

/** The docs sidebar, in section order; each `href` is a Site Path. */
export const docsNav: DocsNav = {
	sections: DOCS_SECTION_ORDER.flatMap((sectionId) => {
		const items = itemsBySection.get(sectionId);
		if (!items || items.length === 0) {
			return [];
		}

		const { title, icon } = DOCS_SECTION_CONFIG[sectionId];
		return [{ id: sectionId, title, icon, items }];
	}),
};

/** The crumb every breadcrumb trail of the site starts with. */
export const HOME_CRUMB: DocsCrumb = { label: 'Home', href: '/' };

/** The breadcrumb trail of the docs page at `currentPath`: Home, Docs, the section and the page. */
export function docsCrumbs(currentPath: string | undefined): DocsCrumb[] {
	return buildDocsCrumbs(docsNav, currentPath, { home: HOME_CRUMB });
}
