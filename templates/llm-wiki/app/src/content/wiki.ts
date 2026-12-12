import type { ContentEntry } from '@ecopages/content-processor/types';
import { z } from 'zod';
import generatedSortOrder from './wiki-sort-order.json' with { type: 'json' };

/** Public URL prefix for wiki pages. */
export const WIKI_ROOT = '/wiki';

export const wikiFrontmatterSchema = z.object({
	title: z.string(),
	summary: z.string().trim().min(1),
	category: z.string(),
	order: z.number().optional(),
	sources: z.array(z.string()).optional(),
	paths: z.array(z.string()).optional(),
	updated: z.string(),
});

export type WikiFrontmatter = z.infer<typeof wikiFrontmatterSchema>;

export type WikiContentEntry = ContentEntry<WikiFrontmatter>;

/** Frontmatter read from a source page before its storage layout supplies a category. */
export const wikiSourceFrontmatterSchema = wikiFrontmatterSchema.extend({
	category: z.string().optional(),
});

export type WikiSourceFrontmatter = z.infer<typeof wikiSourceFrontmatterSchema>;

/** A public category or page identifier accepted in generated paths and URLs. */
export const wikiIdentifierSchema = z
	.string()
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a lowercase kebab-case identifier');

/** Derives the category from a slug like `app/demo` -> `app`. */
export function categoryFromSlug(slug: string): string {
	const slash = slug.indexOf('/');
	return slash === -1 ? slug : slug.slice(0, slash);
}

/** Returns the normalized category emitted for a wiki collection entry. */
export function getCategoryForEntry(entry: ContentEntry<Record<string, unknown>>): string {
	return (entry as WikiContentEntry).category;
}

/**
 * Converts a kebab-case directory name to a human-readable title.
 * @example formatCategoryTitle("getting-started") // "Getting Started"
 * @example formatCategoryTitle("app") // "App"
 */
export function formatCategoryTitle(dirName: string): string {
	return dirName
		.split('-')
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(' ');
}

export type WikiSortOrder = {
	categories: string[];
	pages: Record<string, string[]>;
};

type IndexedSortOrder = {
	order: WikiSortOrder;
	categoryIndex: Map<string, number>;
	pageIndex: Map<string, number>;
};

function indexSortOrder(order: WikiSortOrder): IndexedSortOrder {
	const pageIndex = new Map<string, number>();
	for (const [category, titles] of Object.entries(order.pages)) {
		titles.forEach((title, index) => pageIndex.set(`${category}/${title}`, index));
	}
	return { order, categoryIndex: new Map(order.categories.map((category, index) => [category, index])), pageIndex };
}

/**
 * Category ordering and per-category page ordering from `sortspec.md` files: `categories` orders the directories,
 * `pages` the pages within each category.
 *
 * @remarks
 * It starts from the `wiki-sort-order.json` this module was loaded with, and ingest replaces it with
 * {@link setWikiSortOrder} when it writes a new one. The config process loads this module before the ingest Processor
 * runs, so without that the content processor, which sorts the collection right after ingest, would sort by the order
 * of the previous ingest.
 */
let sortOrder = indexSortOrder(generatedSortOrder);

/** Makes `order`, the sort order ingest just resolved from the vault, the one {@link compareWikiEntries} sorts by. */
export function setWikiSortOrder(order: WikiSortOrder): void {
	sortOrder = indexSortOrder(order);
}

/** Returns the ordered list of category directory names. */
export function getCategoryOrder(): string[] {
	return sortOrder.order.categories;
}

/**
 * Sorts entries by category order (from root sortspec), then by explicit sort
 * order (from per-directory sortspec or frontmatter order field), then by
 * title alphabetically.
 *
 * @remarks
 * Typed over `ContentEntry<Record<string, unknown>>` (not `WikiContentEntry`)
 * so this satisfies `EntryComparator<Record<string, unknown>>` — the type the
 * collections map contextually requires — without a parameter-variance error.
 */
export function compareWikiEntries(
	a: ContentEntry<Record<string, unknown>>,
	b: ContentEntry<Record<string, unknown>>,
): number {
	const entryA = a as WikiContentEntry;
	const entryB = b as WikiContentEntry;
	const categoryA = getCategoryForEntry(entryA);
	const categoryB = getCategoryForEntry(entryB);
	const catOrderA = sortOrder.categoryIndex.get(categoryA) ?? Number.MAX_SAFE_INTEGER;
	const catOrderB = sortOrder.categoryIndex.get(categoryB) ?? Number.MAX_SAFE_INTEGER;

	if (catOrderA !== catOrderB) {
		return catOrderA - catOrderB;
	}

	const sortKeyA = `${categoryA}/${entryA.title}`;
	const sortKeyB = `${categoryB}/${entryB.title}`;
	const sortA = sortOrder.pageIndex.get(sortKeyA) ?? Number.MAX_SAFE_INTEGER;
	const sortB = sortOrder.pageIndex.get(sortKeyB) ?? Number.MAX_SAFE_INTEGER;

	if (sortA !== sortB) {
		return sortA - sortB;
	}

	if (entryA.order !== entryB.order) {
		const orderA = entryA.order ?? Number.MAX_SAFE_INTEGER;
		const orderB = entryB.order ?? Number.MAX_SAFE_INTEGER;
		return orderA - orderB;
	}

	return entryA.title.localeCompare(entryB.title);
}
