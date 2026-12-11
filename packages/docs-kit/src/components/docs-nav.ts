import { toAbsoluteUrl } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import type { DocsSections } from '../config/options.ts';
import { flattenDocsNav } from './adjacent-nav.ts';

/** A page in the docs sidebar. `href` is its Site Path, as `docs.urls.page()` gives it. */
export type DocsNavItem = {
	title: string;
	href: string;
	description?: string;
	/** The key of the page's badge in `docs.badges`. */
	badge?: string;
};

/** A sidebar section, keyed by the first slug segment of its pages. */
export type DocsNavSection<TItem extends DocsNavItem = DocsNavItem> = {
	id: string;
	title: string;
	/** Rendered before the title in the sidebar group header. */
	icon?: JsxRenderable;
	/** The section's landing page, at `/docs/<section>`, which the section title links to. */
	landing?: TItem;
	items: TItem[];
};

/** The docs sidebar: sections in display order, each with its pages in order. */
export type DocsNav<TItem extends DocsNavItem = DocsNavItem> = {
	sections: DocsNavSection<TItem>[];
};

/** The sidebar title of a section, or its id when the site does not declare it. */
export function sectionTitle(sections: DocsSections, section: string): string {
	return Object.hasOwn(sections, section) ? sections[section]!.title : section;
}

/**
 * Groups `items` by section: the declared sections in key order, then the others alphabetically. Items keep their
 * order within a section, and a section with no items is left out.
 *
 * @remarks
 * The one grouping of the sidebar and `llms.txt`, so both list the same sections in the same order.
 */
export function groupBySection<T>(
	items: readonly T[],
	sections: DocsSections,
	sectionOf: (item: T) => string,
): [section: string, items: T[]][] {
	const bySection = new Map<string, T[]>();
	for (const item of items) {
		const section = sectionOf(item);
		bySection.set(section, [...(bySection.get(section) ?? []), item]);
	}
	const undeclared = [...bySection.keys()].filter((section) => !Object.hasOwn(sections, section)).sort();
	return [...Object.keys(sections), ...undeclared].flatMap((section) => {
		const sectionItems = bySection.get(section);
		return sectionItems ? [[section, sectionItems] as [string, T[]]] : [];
	});
}

/** What {@link buildDocsNav} reads from the entries of a collection. */
export type DocsNavEntry = {
	slug: string;
	segments: readonly string[];
	title: string;
	description?: string;
	badge?: string;
};

/** A sidebar item of `entry`, with its page at `href`. */
function navItem(entry: DocsNavEntry, href: string): DocsNavItem {
	return {
		title: entry.title,
		href,
		...(entry.description === undefined ? {} : { description: entry.description }),
		...(entry.badge === undefined ? {} : { badge: entry.badge }),
	};
}

/**
 * Builds a sidebar from the entries of a collection, in their order, grouped by {@link groupBySection}.
 *
 * @param options.sectionOf - The section of an entry, its first slug segment by default.
 * @param options.href - The Site Path of an entry's page.
 * @param options.isLanding - Whether an entry is its section's landing page, which the section links to instead of
 * listing it; none is by default. The first such entry of a section is its landing page.
 *
 * @remarks
 * `docs.nav(entries)` builds the docs sidebar with it; a second collection, such as a `/dev` area, builds its own
 * with its sections and URLs.
 */
export function buildDocsNav<TEntry extends DocsNavEntry>(
	entries: readonly TEntry[],
	options: {
		sections: DocsSections;
		sectionOf?: (entry: TEntry) => string;
		href: (entry: TEntry) => string;
		isLanding?: (entry: TEntry) => boolean;
	},
): DocsNav {
	const sectionOf = options.sectionOf ?? ((entry: TEntry) => entry.segments[0] ?? '');
	const isLanding = options.isLanding ?? (() => false);
	return {
		sections: groupBySection(entries, options.sections, sectionOf).map(([id, sectionEntries]) => {
			const landing = sectionEntries.find(isLanding);
			return {
				id,
				title: sectionTitle(options.sections, id),
				icon: Object.hasOwn(options.sections, id) ? options.sections[id]!.icon : undefined,
				...(landing ? { landing: navItem(landing, options.href(landing)) } : {}),
				items: sectionEntries
					.filter((entry) => entry !== landing)
					.map((entry) => navItem(entry, options.href(entry))),
			};
		}),
	};
}

/** One step of a breadcrumb trail. `href` is a Site Path. */
export type DocsCrumb = {
	label: string;
	href: string;
	/** The key of the page's badge in `docs.badges`, on the crumb of a page that has one. */
	badge?: string;
};

/**
 * Builds the breadcrumb trail of the docs page at `currentPath`: an optional home crumb, Docs, the section and the
 * page.
 *
 * @remarks
 * Docs links to the first page of the docs, and the section to its landing page or else its first page, so they
 * follow the nav instead of a fixed path. The last crumb is the page itself, which `DocsBreadcrumb` renders as the
 * current page and the JSON-LD lists with its URL; on a landing page that is the section crumb, with the landing
 * page's title. A path that is not in the nav has no trail.
 */
export function buildDocsCrumbs(
	nav: DocsNav,
	currentPath: string | undefined,
	options: { home?: DocsCrumb } = {},
): DocsCrumb[] {
	const crumbOf = (item: DocsNavItem): DocsCrumb => ({
		label: item.title,
		href: item.href,
		...(item.badge === undefined ? {} : { badge: item.badge }),
	});
	for (const section of nav.sections) {
		const trail = [...(options.home ? [options.home] : []), { label: 'Docs', href: flattenDocsNav(nav)[0]!.href }];
		if (section.landing && section.landing.href === currentPath) return [...trail, crumbOf(section.landing)];
		const page = section.items.find((item) => item.href === currentPath);
		if (!page) continue;
		return [...trail, { label: section.title, href: (section.landing ?? section.items[0]!).href }, crumbOf(page)];
	}
	return [];
}

/** A schema.org `BreadcrumbList`, the JSON-LD a search engine reads a breadcrumb trail from. */
export type BreadcrumbListJsonLd = {
	'@context': 'https://schema.org';
	'@type': 'BreadcrumbList';
	itemListElement: { '@type': 'ListItem'; position: number; name: string; item: string }[];
};

/**
 * The JSON-LD of a breadcrumb trail, for a `<script type="application/ld+json">` in the page head. Each crumb's Site
 * Path becomes an absolute URL on the app's `baseUrl`, under its `basePath`, as search engines want.
 */
export function breadcrumbListJsonLd(crumbs: readonly DocsCrumb[]): BreadcrumbListJsonLd {
	return {
		'@context': 'https://schema.org',
		'@type': 'BreadcrumbList',
		itemListElement: crumbs.map((crumb, index) => ({
			'@type': 'ListItem',
			position: index + 1,
			name: crumb.label,
			item: toAbsoluteUrl(crumb.href),
		})),
	};
}
