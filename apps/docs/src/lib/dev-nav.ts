import { entries } from 'ecopages:content/dev';
import { buildDocsNav, type DocsCrumb, type DocsNav } from '@ecopages/docs-kit/components';
import type { DocsSection } from '@ecopages/docs-kit/config';
import {
	compareDevEntries,
	DEV_INDEX_SLUG,
	DEV_SECTION_ORDER,
	DEV_SECTION_TITLES,
	devEntryHref,
	type DevContentEntry,
} from '@/content/dev';
import {
	coreIcon,
	integrationsIcon,
	pluginsIcon,
	recipesIcon,
	referenceIcon,
	serverIcon,
} from '@/content/docs/section-icons';
import { HOME_CRUMB } from '@/layouts/site-layout';

/**
 * @remarks Fallback `ecopages:content/*` types use untyped frontmatter until collection generate runs.
 */
export const devEntries = [...entries].map((entry) => entry as DevContentEntry).sort(compareDevEntries);

/** Sidebar for the developer area: one section per `section` frontmatter value, entries in `order`. */
export const devNav: DocsNav = buildDocsNav(devEntries, {
	sections: {
		overview: { title: DEV_SECTION_TITLES.overview, icon: coreIcon },
		build: { title: DEV_SECTION_TITLES.build, icon: serverIcon },
		rendering: { title: DEV_SECTION_TITLES.rendering, icon: integrationsIcon },
		development: { title: DEV_SECTION_TITLES.development, icon: referenceIcon },
		hmr: { title: DEV_SECTION_TITLES.hmr, icon: recipesIcon },
		packages: { title: DEV_SECTION_TITLES.packages, icon: pluginsIcon },
	} satisfies Record<(typeof DEV_SECTION_ORDER)[number], DocsSection>,
	sectionOf: (entry) => entry.section,
	href: (entry) => devEntryHref(entry.slug),
});

/**
 * The breadcrumb trail of the developer page at `currentPath`: Home, Developers, then the page, which the overview
 * at `/dev` already is.
 */
export function devCrumbs(currentPath: string | undefined): DocsCrumb[] {
	const page = devNav.sections.flatMap((section) => section.items).find((item) => item.href === currentPath);
	if (!page) return [];
	const area = { label: 'Developers', href: devEntryHref(DEV_INDEX_SLUG) };
	return page.href === area.href ? [HOME_CRUMB, area] : [HOME_CRUMB, area, { label: page.title, href: page.href }];
}
