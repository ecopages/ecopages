import type { JsxRenderable } from '@ecopages/jsx';
import { entries } from 'ecopages:content/docs';
import { DOCS_ROOT } from '@ecopages/docs-kit/config';
import { docs } from '@/docs.config';
import { compareDocsEntries, DOCS_SECTION_CONFIG, DOCS_SECTION_ORDER, type DocsSectionId } from '@/content/docs';

export type DocsNavItem = {
	title: string;
	description: string;
	href: string;
	section: string;
	slug: string;
};

export type DocsNavSection = {
	id: string;
	title: string;
	icon: JsxRenderable;
	items: DocsNavItem[];
};

export type DocsNav = {
	rootDir: string;
	sections: DocsNavSection[];
};

const itemsBySection = new Map<string, DocsNavItem[]>();

for (const entry of [...entries].sort(compareDocsEntries)) {
	const sectionId = entry.segments[0]!;
	const pageSlug = entry.segments[entry.segments.length - 1]!;
	const items = itemsBySection.get(sectionId) ?? [];

	items.push({
		title: entry.title,
		description: entry.description,
		href: docs.urls.page(entry),
		section: sectionId,
		slug: pageSlug,
	});
	itemsBySection.set(sectionId, items);
}

export const docsNav: DocsNav = {
	rootDir: DOCS_ROOT,
	sections: DOCS_SECTION_ORDER.flatMap((sectionId) => {
		const items = itemsBySection.get(sectionId);
		if (!items || items.length === 0) {
			return [];
		}

		const config = DOCS_SECTION_CONFIG[sectionId as DocsSectionId];

		return [
			{
				id: sectionId,
				title: config.title,
				icon: config.icon,
				items,
			},
		];
	}),
};
