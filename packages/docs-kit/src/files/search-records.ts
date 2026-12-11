import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import type { ExtractedDoc } from '../extract/extract-doc.ts';
import type { SearchRecord } from '../search/types.ts';
import { sectionTitle } from '../components/docs-nav.ts';

/** What a page's Search records carry besides its Extraction. */
export type SearchPage = {
	/** The page's key in the index, unique in its index; each heading record adds `#` and its anchor. */
	key: string;
	/** The page URL the records link to, under the app's `basePath`. */
	url: string;
	/** The title of the sidebar section the page is in. */
	section: string;
	/** The label of the page's badge, when it has one. */
	badge?: string;
};

/**
 * The Search records of one extracted docs page, at its `docs.urls` page and under its sidebar section: the title of
 * its first slug segment, or the segment itself when the site does not declare it, as in `llms.txt`.
 */
export function toSearchRecords(docs: Docs, entry: DocsEntry, extracted: ExtractedDoc): SearchRecord[] {
	return searchRecordsOf(docsSearchPage(docs, entry), extracted);
}

/** The key, URL and section of a docs page's records. */
export function docsSearchPage(docs: Docs, entry: DocsEntry): SearchPage {
	return {
		key: entry.slug,
		url: docs.urls.href(docs.urls.page(entry)),
		section: sectionTitle(docs.sections, entry.segments[0] ?? ''),
		...badgeOf(docs, entry),
	};
}

/** The label of `entry`'s badge, as a record carries it. */
export function badgeOf(docs: Docs, entry: DocsEntry): { badge?: string } {
	return entry.badge !== undefined && Object.hasOwn(docs.badges, entry.badge)
		? { badge: docs.badges[entry.badge]!.label }
		: {};
}

/**
 * The Search records of one extracted page: one per section, each linking to its heading id.
 *
 * @remarks
 * The page description is searched with the text before the first heading, so a page whose body starts with a
 * heading still gets a record for its top, at anchor `''`. A page with no text at all keeps that top record, so its
 * title still finds it.
 */
export function searchRecordsOf({ key, url, section, badge }: SearchPage, extracted: ExtractedDoc): SearchRecord[] {
	const badged = badge === undefined ? {} : { badge };
	const introText = extracted.sections.find((candidate) => candidate.id === '')?.text;
	const intro = [extracted.description, introText].filter(Boolean).join('\n\n');
	const records: SearchRecord[] = extracted.sections
		.filter(({ id }) => id !== '')
		.map(({ id, heading, text }) => ({
			id: `${key}#${id}`,
			url,
			anchor: id,
			page: extracted.title,
			heading,
			text,
			section,
			...badged,
		}));
	if (intro || records.length === 0) {
		records.unshift({
			id: key,
			url,
			anchor: '',
			page: extracted.title,
			heading: extracted.title,
			text: intro,
			section,
			...badged,
		});
	}
	return records;
}
