import { entries } from 'ecopages:content/dev';
import type { DocsCrumb, DocsNav } from '@ecopages/docs-kit/components';
import type { JsxRenderable } from '@ecopages/jsx';
import {
	compareDevEntries,
	DEV_ROOT,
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
import { HOME_CRUMB } from '@/lib/content-nav';

/**
 * @remarks Fallback `ecopages:content/*` types use untyped frontmatter until collection generate runs.
 */
export const devEntries = [...entries].map((entry) => entry as DevContentEntry).sort(compareDevEntries);

const SECTION_ICONS: Record<(typeof DEV_SECTION_ORDER)[number], JsxRenderable> = {
	overview: coreIcon,
	build: serverIcon,
	rendering: integrationsIcon,
	development: referenceIcon,
	hmr: recipesIcon,
	packages: pluginsIcon,
};

/** Sidebar for the developer area: one section per `section` frontmatter value, entries in `order`. */
export const devNav: DocsNav = {
	sections: DEV_SECTION_ORDER.flatMap((sectionId) => {
		const items = devEntries
			.filter((entry) => entry.section === sectionId)
			.map((entry) => ({ title: entry.title, href: devEntryHref(entry.slug) }));

		return items.length === 0
			? []
			: [{ id: sectionId, title: DEV_SECTION_TITLES[sectionId], icon: SECTION_ICONS[sectionId], items }];
	}),
};

/**
 * The breadcrumb trail of the developer page at `currentPath`: Home, Developers, then the page, which the overview
 * at `/dev` already is.
 */
export function devCrumbs(currentPath: string | undefined): DocsCrumb[] {
	const page = devNav.sections.flatMap((section) => section.items).find((item) => item.href === currentPath);
	if (!page) return [];
	const area = { label: 'Developers', href: DEV_ROOT };
	return page.href === DEV_ROOT ? [HOME_CRUMB, area] : [HOME_CRUMB, area, { label: page.title, href: page.href }];
}
