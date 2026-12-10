import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import type { ExtractedDoc } from '../extract/extract-doc.ts';
import type { SearchRecord } from '../search/types.ts';
import { sectionTitle } from './section-title.ts';

/**
 * The Search records of one extracted page: one per section, each linking to its heading id.
 *
 * @remarks
 * The page description is searched with the text before the first heading, so a page whose body starts with a
 * heading still gets a record for its top, at anchor `''`. A page with no text at all keeps that top record, so its
 * title still finds it. The section is the sidebar title of the page's first slug segment, or the segment itself
 * when the site does not declare it, as in `llms.txt`.
 */
export function toSearchRecords(docs: Docs, entry: DocsEntry, extracted: ExtractedDoc): SearchRecord[] {
	const url = docs.urls.href(docs.urls.page(entry));
	const section = sectionTitle(docs.sections, entry.segments[0] ?? '');
	const introText = extracted.sections.find((candidate) => candidate.id === '')?.text;
	const intro = [extracted.description, introText].filter(Boolean).join('\n\n');
	const records: SearchRecord[] = extracted.sections
		.filter(({ id }) => id !== '')
		.map(({ id, heading, text }) => ({
			id: `${entry.slug}#${id}`,
			url,
			anchor: id,
			page: extracted.title,
			heading,
			text,
			section,
		}));
	if (intro || records.length === 0) {
		records.unshift({
			id: entry.slug,
			url,
			anchor: '',
			page: extracted.title,
			heading: extracted.title,
			text: intro,
			section,
		});
	}
	return records;
}
