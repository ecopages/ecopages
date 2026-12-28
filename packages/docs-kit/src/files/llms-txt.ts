import { isDocsLanding, type DocsUrls } from '../config/urls.ts';
import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry, DocsSections, LlmsTxtLink, LlmsTxtOptions } from '../config/options.ts';
import { groupBySection, nestSectionEntries, sectionTitle } from '../components/docs-nav.ts';

/**
 * Renders `llms.txt`: the title, summary and preamble, then every page that does not set `llms: false`, grouped by
 * section in sidebar order, each section's landing page first, then each top-level page followed by its nested
 * children, then the extra sections.
 *
 * @remarks
 * A page links to its Markdown twin when the site has twins, and to its HTML page otherwise. Sections the site does
 * not declare follow the declared ones, alphabetically, under their slug segment, as in the sidebar. Every link is
 * absolute, on the app's `baseUrl`. A page with a badge has its label after the title in the link text, as in
 * `[Forms (Experimental)](...)`.
 */
export function renderLlmsTxt(
	entries: readonly DocsEntry[],
	{
		options,
		sections,
		badge,
		urls,
		preamble,
	}: {
		options: LlmsTxtOptions & { title: string };
		sections: DocsSections;
		badge: Docs['badge'];
		urls: DocsUrls;
		/** The text of `options.preambleFile`, read by the caller. */
		preamble?: string;
	},
): string {
	const lines = [`# ${options.title}`, ''];
	if (options.summary) lines.push(`> ${options.summary}`, '');
	if (preamble?.trim()) lines.push(preamble.trim(), '');

	for (const [section, sectionPages] of groupBySection(entries, sections, (entry) => entry.segments[0] ?? '')) {
		const landing = sectionPages.filter((page) => isDocsLanding(page));
		const nested = nestSectionEntries(sectionPages.filter((page) => !isDocsLanding(page)));
		const pages = [...landing, ...nested.flatMap(({ entry, children }) => [entry, ...children])].filter(
			(page) => page.llms !== false,
		);
		if (pages.length === 0) continue;
		const links = pages.map((page) => ({
			title: withBadgeLabel(page.title, badge(page.badge)?.label),
			path: urls.markdownTwin(page) ?? urls.page(page),
		}));
		lines.push(...linkList(sectionTitle(sections, section), links, urls));
	}
	for (const extra of options.extraSections ?? []) lines.push(...linkList(extra.title, extra.links, urls));

	return `${lines.join('\n').trimEnd()}\n`;
}

/** `title` with a badge's `label` after it, as text that names a page with its badge does. */
export function withBadgeLabel(title: string, label: string | undefined): string {
	return label === undefined ? title : `${title} (${label})`;
}

function linkList(title: string, links: readonly LlmsTxtLink[], urls: DocsUrls): string[] {
	return [`## ${title}`, '', ...links.map((link) => `- [${link.title}](${urls.absolute(link.path)})`), ''];
}
