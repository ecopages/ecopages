import type { JsxRenderable } from '@ecopages/jsx';
import type { DocsNav, DocsNavItem } from '@ecopages/docs-kit/components';
import type { Docs, DocsEntry } from '@ecopages/docs-kit/config';
import { DocsBadge } from '@ecopages/docs-kit/layouts';

/**
 * A section of the sidebar with no landing page, `content/docs/<section>/index.mdx`, and the landing entry the kit
 * generates for it in its place: `<section>/index`, titled with the section's title.
 *
 * @remarks
 * The entry has the slug an authored landing page has, so `docs.urls` serves it at `<root>/<section>` with its
 * Markdown twin at `<root>/<section>.md`, and a `title` option names it as it names a page. Only its body differs: it
 * lists the section's pages. `files/section-index.ts` derives the same indexes from the same nav for the twin, the
 * search index and `llms.txt`.
 */
export type DocsPageSectionIndex = {
	entry: DocsEntry;
	items: readonly DocsNavItem[];
};

/** The generated index of every section of `nav` that has pages and no landing page, in sidebar order. */
export function sectionIndexesOf(nav: DocsNav): DocsPageSectionIndex[] {
	return nav.sections
		.filter((section) => !section.landing && section.items.length > 0)
		.map((section) => ({
			entry: { slug: `${section.id}/index`, segments: [section.id, 'index'], title: section.title },
			items: section.items,
		}));
}

function renderSectionItem(docs: Docs, item: DocsNavItem): JsxRenderable {
	return (
		<li>
			<a href={docs.urls.href(item.href)}>{item.title}</a>
			{item.badge ? (
				<>
					{' '}
					<DocsBadge docs={docs} badge={item.badge} compact />
				</>
			) : null}
			{item.description ? <p>{item.description}</p> : null}
			{item.children?.length ? <ul>{item.children.map((child) => renderSectionItem(docs, child))}</ul> : null}
		</li>
	);
}

/**
 * The body of a generated section index: the section's title, then each of its pages with its badge, description and
 * nested children, in sidebar order.
 */
export function DocsSectionIndexView({ docs, index }: { docs: Docs; index: DocsPageSectionIndex }): JsxRenderable {
	return (
		<>
			<h1>{index.entry.title}</h1>
			<ul class="docs-section-index">{index.items.map((item) => renderSectionItem(docs, item))}</ul>
		</>
	);
}
