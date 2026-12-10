import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import type { ExtractedDoc } from '../extract/extract-doc.ts';
import type { SearchRecord } from '../search/types.ts';

/**
 * The Search records of one extracted page: one per section, each linking to its heading id.
 *
 * @remarks
 * The page description is searched with the text before the first heading, so a page whose body starts with a
 * heading still gets a record for its top, at anchor `''`. The section is the sidebar title of the page's first slug
 * segment, or the segment itself when the site does not declare it, as in `llms.txt`.
 */
export function toSearchRecords(docs: Docs, entry: DocsEntry, extracted: ExtractedDoc): SearchRecord[] {
	const url = docs.urls.page(entry);
	const segment = entry.segments[0] ?? '';
	const section = Object.hasOwn(docs.sections, segment) ? docs.sections[segment]!.title : segment;
	const introText = extracted.sections.find((candidate) => candidate.id === '')?.text;
	const intro = [extracted.description, introText].filter(Boolean).join('\n\n');
	const records: SearchRecord[] = [];
	if (intro) {
		records.push({
			id: entry.slug,
			url,
			anchor: '',
			page: extracted.title,
			heading: extracted.title,
			text: intro,
			section,
		});
	}
	for (const { id, heading, text } of extracted.sections) {
		if (id === '') continue;
		records.push({ id: `${entry.slug}#${id}`, url, anchor: id, page: extracted.title, heading, text, section });
	}
	return records;
}
