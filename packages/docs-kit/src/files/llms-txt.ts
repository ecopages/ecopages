import type { DocsUrls } from '../config/urls.ts';
import type { DocsEntry, DocsSections, LlmsTxtLink, LlmsTxtOptions } from '../config/options.ts';
import { groupBySection, sectionTitle } from '../components/docs-nav.ts';

/**
 * Renders `llms.txt`: the title, summary and preamble, then every page that does not set `llms: false`, grouped by
 * section in sidebar order, then the extra sections.
 *
 * @remarks
 * A page links to its Markdown twin when the site has twins, and to its HTML page otherwise. Sections the site does
 * not declare follow the declared ones, alphabetically, under their slug segment, as in the sidebar. Every link is
 * absolute, on the app's `baseUrl`.
 */
export function renderLlmsTxt(
	entries: readonly DocsEntry[],
	{
		options,
		sections,
		urls,
		preamble,
	}: {
		options: LlmsTxtOptions & { title: string };
		sections: DocsSections;
		urls: DocsUrls;
		/** The text of `options.preambleFile`, read by the caller. */
		preamble?: string;
	},
): string {
	const lines = [`# ${options.title}`, ''];
	if (options.summary) lines.push(`> ${options.summary}`, '');
	if (preamble?.trim()) lines.push(preamble.trim(), '');

	const listed = entries.filter((entry) => entry.llms !== false);
	for (const [section, pages] of groupBySection(listed, sections, (entry) => entry.segments[0] ?? '')) {
		const links = pages.map((page) => ({ title: page.title, path: urls.markdownTwin(page) ?? urls.page(page) }));
		lines.push(...linkList(sectionTitle(sections, section), links, urls));
	}
	for (const extra of options.extraSections ?? []) lines.push(...linkList(extra.title, extra.links, urls));

	return `${lines.join('\n').trimEnd()}\n`;
}

function linkList(title: string, links: readonly LlmsTxtLink[], urls: DocsUrls): string[] {
	return [`## ${title}`, '', ...links.map((link) => `- [${link.title}](${urls.absolute(link.path)})`), ''];
}
