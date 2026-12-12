import type { JsxRenderable } from '@ecopages/jsx';
import { findAdjacentNavItems, type DocsNav } from '@ecopages/docs-kit/components';
import type { Docs } from '@ecopages/docs-kit/config';

export type DocsPaginationProps = {
	docs: Docs;
	nav: DocsNav;
	/** The Site Path of the current page. */
	currentPath?: string;
};

/**
 * Previous and next links for the current docs page, rendered on the server.
 *
 * @remarks
 * Every client navigation fetches and swaps the page region that contains this nav, so the links follow the route
 * without client code.
 */
export function DocsPagination({ docs, nav, currentPath }: DocsPaginationProps): JsxRenderable {
	const adjacent = currentPath ? findAdjacentNavItems(nav, currentPath) : null;
	if (!adjacent || (!adjacent.prev && !adjacent.next)) return null;

	return (
		<nav class="docs-pagination" aria-label="Pagination">
			{adjacent.prev ? (
				<a
					href={docs.urls.href(adjacent.prev.href)}
					class="docs-pagination__link"
					data-direction="prev"
					rel="prev"
				>
					<span class="docs-pagination__label">Previous</span>
					<span class="docs-pagination__title">{adjacent.prev.title}</span>
				</a>
			) : (
				<div></div>
			)}
			{adjacent.next ? (
				<a
					href={docs.urls.href(adjacent.next.href)}
					class="docs-pagination__link"
					data-direction="next"
					rel="next"
				>
					<span class="docs-pagination__label">Next</span>
					<span class="docs-pagination__title">{adjacent.next.title}</span>
				</a>
			) : null}
		</nav>
	);
}
