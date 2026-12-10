import { entries } from 'ecopages:content/docs';
import type { DocsNav, DocsNavItem } from '@ecopages/docs-kit/components';
import { docs } from '@/docs.config';
import { compareDocsEntries, DOCS_SECTION_CONFIG, DOCS_SECTION_ORDER, type DocsSectionId } from '@/content/docs';

/** A sidebar page, with the section and slug the homepage cards read. */
export type DocsNavPage = DocsNavItem & {
	description: string;
	section: string;
	slug: string;
};

const itemsBySection = new Map<string, DocsNavPage[]>();

for (const entry of [...entries].sort(compareDocsEntries)) {
	const sectionId = entry.segments[0]!;
	const items = itemsBySection.get(sectionId) ?? [];

	items.push({
		title: entry.title,
		description: entry.description,
		href: docs.urls.page(entry),
		section: sectionId,
		slug: entry.segments[entry.segments.length - 1]!,
	});
	itemsBySection.set(sectionId, items);
}

/** The docs sidebar, in section order; each `href` is a Site Path. */
export const docsNav: DocsNav<DocsNavPage> = {
	sections: DOCS_SECTION_ORDER.flatMap((sectionId) => {
		const items = itemsBySection.get(sectionId);
		if (!items || items.length === 0) {
			return [];
		}

		const config = DOCS_SECTION_CONFIG[sectionId as DocsSectionId];

		return [{ id: sectionId, title: config.title, icon: config.icon, items }];
	}),
};
