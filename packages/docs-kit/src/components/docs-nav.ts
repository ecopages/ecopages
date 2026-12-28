import { toAbsoluteUrl } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DEFAULT_DOCS_LABELS } from '../config/labels.ts';
import type { DocsSections } from '../config/options.ts';
import { isDocsGroupIndex } from '../config/urls.ts';
import { flattenDocsNav } from './adjacent-nav.ts';

/** A page in the docs sidebar. `href` is its Site Path, as `docs.urls.page()` gives it. */
export type DocsNavItem = {
	title: string;
	href: string;
	description?: string;
	/** The key of the page's badge in `docs.badges`. */
	badge?: string;
	/** One sub-level of nested child pages (`<section>/<group>/*.mdx` under `<section>/<group>/index.mdx`). */
	children?: DocsNavItem[];
};

/** A sidebar section, keyed by the first slug segment of its pages. */
export type DocsNavSection<TItem extends DocsNavItem = DocsNavItem> = {
	id: string;
	title: string;
	/** Rendered before the title in the sidebar group header. */
	icon?: JsxRenderable;
	/** The section's landing page, at `<root>/<section>`, which the section title links to. */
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

/** A top-level entry in a section together with any nested child entries (`<section>/<group>/*.mdx`). */
export type NestedSectionEntry<TEntry extends DocsNavEntry> = {
	entry: TEntry;
	children: TEntry[];
};

/**
 * Organizes the non-landing entries of one section into top-level pages and one sub-level of nested children:
 * `<section>/<group>/index` is a parent page, and sibling `<section>/<group>/<child>` entries become its `children`.
 *
 * @remarks
 * Top-level pages keep their order from `entries` (using the parent's position for a group, not its children's), and
 * children keep their relative order under their parent. Shared by {@link buildDocsNav}, `llms.txt` and generated
 * section indexes so all three agree on order and nesting rules.
 *
 * @throws When an entry is nested deeper than one sub-level (`segments.length > 3`), when a child has no sibling
 * `<section>/<group>/index` parent page, or when both `<section>/<group>` and `<section>/<group>/index` exist.
 */
export function nestSectionEntries<TEntry extends DocsNavEntry>(
	entries: readonly TEntry[],
): NestedSectionEntry<TEntry>[] {
	const groupParents = new Map<string, TEntry>();
	const groupChildren = new Map<string, TEntry[]>();
	const topLevel: Array<{ entry: TEntry; groupKey?: string }> = [];

	for (const entry of entries) {
		if (entry.segments.length > 3) {
			throw new Error(
				`[@ecopages/docs-kit] The docs entry "${entry.slug}" is nested too deeply: at most one sub-level (<section>/<group>/<page>.mdx) is supported.`,
			);
		}
		if (entry.segments.length === 3) {
			const groupKey = `${entry.segments[0]}/${entry.segments[1]}`;
			if (isDocsGroupIndex(entry)) {
				groupParents.set(groupKey, entry);
				topLevel.push({ entry, groupKey });
			} else {
				const list = groupChildren.get(groupKey);
				if (list) list.push(entry);
				else groupChildren.set(groupKey, [entry]);
			}
		} else {
			topLevel.push({ entry });
		}
	}

	for (const [groupKey, children] of groupChildren) {
		if (!groupParents.has(groupKey)) {
			const parentFolder = children[0]!.segments[0]!;
			throw new Error(
				`[@ecopages/docs-kit] The docs entry "${children[0]!.slug}" has no parent page: add "${groupKey}/index.mdx" to create its parent page, or move it directly under "${parentFolder}/".`,
			);
		}
	}

	for (const { entry, groupKey } of topLevel) {
		if (!groupKey && entry.segments.length === 2) {
			const candidateKey = `${entry.segments[0]}/${entry.segments[1]}`;
			const conflict = groupParents.get(candidateKey);
			if (conflict) {
				throw new Error(
					`[@ecopages/docs-kit] Both "${entry.slug}" and "${conflict.slug}" map to the same page path "${candidateKey}": remove one of them.`,
				);
			}
		}
	}

	return topLevel.map(({ entry, groupKey }) => ({
		entry,
		children: groupKey ? (groupChildren.get(groupKey) ?? []) : [],
	}));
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
 * with its sections and URLs. One sub-level of folder nesting (`<section>/<group>/index` plus sibling
 * `<section>/<group>/*` entries) becomes a parent item with `children`; deeper nesting, orphan children without a
 * sibling `index`, or a flat `<section>/<group>` colliding with `<section>/<group>/index` throw.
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
			const nonLanding = sectionEntries.filter((entry) => entry !== landing);
			return {
				id,
				title: sectionTitle(options.sections, id),
				icon: Object.hasOwn(options.sections, id) ? options.sections[id]!.icon : undefined,
				...(landing ? { landing: navItem(landing, options.href(landing)) } : {}),
				items: nestSectionEntries(nonLanding).map(({ entry, children }) => {
					const item = navItem(entry, options.href(entry));
					return children.length > 0
						? { ...item, children: children.map((child) => navItem(child, options.href(child))) }
						: item;
				}),
			};
		}),
	};
}

/** One step of a breadcrumb trail. `href` is a Site Path. */
export type DocsCrumb = {
	label: string;
	href: string;
};

/**
 * Builds the breadcrumb trail of the docs page at `currentPath`: an optional home crumb, Docs (`label`, the site's
 * `docs.labels.docs`), the section, the parent page when `currentPath` is a nested child, and the page.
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
	options: { home?: DocsCrumb; label?: string } = {},
): DocsCrumb[] {
	const label = options.label ?? DEFAULT_DOCS_LABELS.docs;
	const crumbOf = (item: DocsNavItem): DocsCrumb => ({ label: item.title, href: item.href });
	for (const section of nav.sections) {
		const trail = [...(options.home ? [options.home] : []), { label, href: flattenDocsNav(nav)[0]!.href }];
		if (section.landing && section.landing.href === currentPath) return [...trail, crumbOf(section.landing)];
		const sectionCrumb = (): DocsCrumb => ({
			label: section.title,
			href: (section.landing ?? section.items[0]!).href,
		});
		for (const page of section.items) {
			if (page.href === currentPath) return [...trail, sectionCrumb(), crumbOf(page)];
			const child = page.children?.find((candidate) => candidate.href === currentPath);
			if (child) return [...trail, sectionCrumb(), crumbOf(page), crumbOf(child)];
		}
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
