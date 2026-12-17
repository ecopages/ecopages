import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry, DocsSections } from '../config/options.ts';
import type { DocsUrls } from '../config/urls.ts';
import { renderLlmsTxt } from './llms-txt.ts';

/**
 * Renders `/index.md`: the site's title and description, then the page index `llms.txt` holds, then a link to
 * `llms.txt` when the site has one.
 *
 * @remarks
 * It reuses {@link renderLlmsTxt} for the index, so the home twin and `llms.txt` list the same pages in the same
 * order and cannot drift. The body starts with a top-level heading, as an agent expects of Markdown.
 */
export function renderHomeMarkdown(
	entries: readonly DocsEntry[],
	{
		title,
		description,
		sections,
		badge,
		urls,
		llmsTxt,
	}: {
		title: string;
		description: string;
		sections: DocsSections;
		badge: Docs['badge'];
		urls: DocsUrls;
		llmsTxt: boolean;
	},
): string {
	const index = renderLlmsTxt(entries, { options: { title, summary: description }, sections, badge, urls });
	if (!llmsTxt) return index;
	return `${index}\n## Full index\n\n- [llms.txt](${urls.absolute(urls.llmsTxt())})\n`;
}
