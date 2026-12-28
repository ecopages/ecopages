export type AdjacentNavLink = {
	href: string;
	title: string;
	children?: readonly AdjacentNavLink[];
};

export type AdjacentNav<T extends AdjacentNavLink = AdjacentNavLink> = {
	sections: Array<{ landing?: T; items: Array<T & { children?: readonly T[] }> }>;
};

/**
 * Every page of a docs nav in sidebar order, the sequence previous and next links follow: each section's landing
 * page, when it has one, then each page followed by its nested children.
 */
export function flattenDocsNav<T extends AdjacentNavLink>(nav: AdjacentNav<T>): T[] {
	return nav.sections.flatMap((section) => {
		const pages = section.items.flatMap((item) => (item.children?.length ? [item, ...item.children] : [item]));
		return section.landing ? [section.landing, ...pages] : pages;
	});
}

/**
 * Finds the pages before and after `href` in sidebar order, or `null` when `href` is not in the nav.
 *
 * @remarks
 * Rendered on the server by `DocsPagination`. Every client navigation swaps the page region that holds it,
 * so the links follow the route without client code.
 */
export function findAdjacentNavItems<T extends AdjacentNavLink>(
	nav: AdjacentNav<T>,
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
