import type { JsxRenderable } from '@ecopages/jsx';
import { flattenDocsNav } from './adjacent-nav.ts';

/** A page in the docs sidebar. `href` is its Site Path, as `docs.urls.page()` gives it. */
export type DocsNavItem = {
	title: string;
	href: string;
	description?: string;
};

/** A sidebar section, keyed by the first slug segment of its pages. */
export type DocsNavSection<TItem extends DocsNavItem = DocsNavItem> = {
	id: string;
	title: string;
	/** Rendered before the title in the sidebar group header. */
	icon?: JsxRenderable;
	items: TItem[];
};

/** The docs sidebar: sections in display order, each with its pages in order. */
export type DocsNav<TItem extends DocsNavItem = DocsNavItem> = {
	sections: DocsNavSection<TItem>[];
};

/** One step of a breadcrumb trail. `href` is a Site Path. */
export type DocsCrumb = {
	label: string;
	href: string;
};

/**
 * Builds the breadcrumb trail of the docs page at `currentPath`: an optional home crumb, Docs, the section and the
 * page.
 *
 * @remarks
 * Docs and the section link to the first page of the docs and of the section, so they follow the nav instead of a
 * fixed path. The last crumb is the page itself, which `DocsBreadcrumb` renders as the current page and the JSON-LD
 * lists with its URL. A path that is not in the nav has no trail.
 */
export function buildDocsCrumbs(
	nav: DocsNav,
	currentPath: string | undefined,
	options: { home?: DocsCrumb } = {},
): DocsCrumb[] {
	for (const section of nav.sections) {
		const page = section.items.find((item) => item.href === currentPath);
		if (!page) continue;
		return [
			...(options.home ? [options.home] : []),
			{ label: 'Docs', href: flattenDocsNav(nav)[0]!.href },
			{ label: section.title, href: section.items[0]!.href },
			{ label: page.title, href: page.href },
		];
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
 * The JSON-LD of a breadcrumb trail, for a `<script type="application/ld+json">` in the page head.
 *
 * @param toAbsoluteUrl - Turns a crumb's Site Path into an absolute URL, such as
 * `(path) => docs.urls.absolute(path, appConfig.baseUrl)`.
 *
 * @remarks
 * Search engines want absolute URLs, and only a Page's hooks know the app's `baseUrl`, so the head renders it from
 * the trail `DocsBreadcrumb` shows rather than the layout.
 */
export function breadcrumbListJsonLd(
	crumbs: readonly DocsCrumb[],
	toAbsoluteUrl: (path: string) => string,
): BreadcrumbListJsonLd {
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
