import { nestSectionEntries, type NestedSectionEntry } from '../components/docs-nav.ts';
import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import type { ExtractedDoc } from '../extract/extract-doc.ts';
import { withBadgeLabel } from './llms-txt.ts';

/**
 * A section with no landing page and the landing entry `docsPage()` generates for it, `<section>/index`, with the
 * section's pages in sidebar order.
 *
 * @remarks
 * The Page derives the same indexes from the same nav (`page/section-index.tsx`), so the route, the Markdown twin,
 * the search index and `llms.txt` agree on which sections have one.
 */
export type SectionIndex = {
	entry: DocsEntry;
	pages: readonly DocsEntry[];
	groups: readonly NestedSectionEntry<DocsEntry>[];
};

/** The generated index of every section of `entries` that has pages and no landing page, in sidebar order. */
export function sectionIndexes(docs: Docs, entries: readonly DocsEntry[]): SectionIndex[] {
	return docs
		.nav(entries)
		.sections.filter((section) => !section.landing && section.items.length > 0)
		.map((section) => {
			const groups = nestSectionEntries(
				entries.filter((entry) => entry.segments.length >= 2 && entry.segments[0] === section.id),
			);
			return {
				entry: { slug: `${section.id}/index`, segments: [section.id, 'index'], title: section.title },
				pages: groups.flatMap(({ entry, children }) => [entry, ...children]),
				groups,
			};
		});
}

/**
 * A section index as Extraction gives a page: its Markdown, the section's title over a list of its pages, each
 * linking its Markdown twin, or its page when it has none, absolute on the app's `baseUrl` as in `llms.txt`, with its
 * badge label and description; and one empty section, so its search record is found by the section's title alone and
 * never ranks above the pages it lists.
 *
 * @remarks
 * It reads the `baseUrl` through `docs.urls.absolute()`, so call it while a Generated File's `content` runs.
 */
export function extractSectionIndex(docs: Docs, index: SectionIndex): ExtractedDoc {
	const { urls } = docs;
	const formatLine = (page: DocsEntry, indent = '') => {
		const title = withBadgeLabel(page.title, docs.badge(page.badge)?.label);
		const link = `[${title}](${urls.absolute(urls.markdownTwin(page) ?? urls.page(page))})`;
		return page.description ? `${indent}- ${link}: ${page.description}` : `${indent}- ${link}`;
	};
	const lines = index.groups.flatMap(({ entry, children }) => [
		formatLine(entry),
		...children.map((child) => formatLine(child, '  ')),
	]);
	return {
		slug: index.entry.slug,
		title: index.entry.title,
		markdown: `# ${index.entry.title}\n\n${lines.join('\n')}\n`,
		sections: [{ id: '', depth: 1, heading: index.entry.title, text: '' }],
	};
}
