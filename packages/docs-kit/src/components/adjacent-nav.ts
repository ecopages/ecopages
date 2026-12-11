export type AdjacentNavLink = {
	href: string;
	title: string;
};

export type AdjacentNav = {
	sections: Array<{ landing?: AdjacentNavLink; items: AdjacentNavLink[] }>;
};

/**
 * Every page of a docs nav in sidebar order, the sequence previous and next links follow: each section's landing
 * page, when it has one, then its pages.
 */
export function flattenDocsNav<T extends AdjacentNavLink>(nav: { sections: Array<{ landing?: T; items: T[] }> }): T[] {
	return nav.sections.flatMap((section) => (section.landing ? [section.landing, ...section.items] : section.items));
}

/**
 * Finds the pages before and after `href` in sidebar order, or `null` when `href` is not in the nav.
 *
 * @remarks
 * Rendered on the server by `DocsPagination`. Every client navigation swaps the page region that holds it,
 * so the links follow the route without client code.
 */
export function findAdjacentNavItems<T extends AdjacentNavLink>(
	nav: { sections: Array<{ landing?: T; items: T[] }> },
	href: string,
): { prev: T | null; next: T | null } | null {
	const pages = flattenDocsNav(nav);
	const index = pages.findIndex((page) => page.href === href);
	if (index === -1) {
		return null;
	}

	return {
		prev: index > 0 ? pages[index - 1]! : null,
		next: index < pages.length - 1 ? pages[index + 1]! : null,
	};
}
