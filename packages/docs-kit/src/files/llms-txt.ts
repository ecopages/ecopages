import type { DocsUrls } from '../config/urls.ts';
import type { DocsEntry, DocsSections, LlmsTxtLink, LlmsTxtOptions } from '../config/options.ts';
import { sectionTitle } from './section-title.ts';

/**
 * Renders `llms.txt`: the title, summary and preamble, then every page that does not set `llms: false`, grouped by
 * section in sidebar order, then the extra sections.
 *
 * @remarks
 * A page links to its Markdown twin when the site has twins, and to its HTML page otherwise. Sections the site does
 * not declare follow the declared ones, alphabetically, under their slug segment. Every link is absolute, built by
 * `urls` on `origin`, the app's `baseUrl`.
 */
export function renderLlmsTxt(
	entries: readonly DocsEntry[],
	{
		options,
		sections,
		urls,
		origin,
		preamble,
	}: {
		options: LlmsTxtOptions;
		sections: DocsSections;
		urls: DocsUrls;
		origin: string;
		/** The text of `options.preambleFile`, read by the caller. */
		preamble?: string;
	},
): string {
	const lines = [`# ${options.title}`, ''];
	if (options.summary) lines.push(`> ${options.summary}`, '');
	if (preamble?.trim()) lines.push(preamble.trim(), '');

	for (const [section, pages] of pagesInSidebarOrder(entries, sections)) {
		const links = pages.map((page) => ({ title: page.title, path: urls.markdownTwin(page) ?? urls.page(page) }));
		lines.push(...linkList(origin, sectionTitle(sections, section), links, urls));
	}
	for (const extra of options.extraSections ?? []) lines.push(...linkList(origin, extra.title, extra.links, urls));

	return `${lines.join('\n').trimEnd()}\n`;
}

/** The pages `llms.txt` lists, grouped by section: declared sections in order, then the others alphabetically. */
function pagesInSidebarOrder(entries: readonly DocsEntry[], sections: DocsSections): [string, DocsEntry[]][] {
	const pagesBySection = new Map<string, DocsEntry[]>();
	for (const entry of entries) {
		if (entry.llms === false) continue;
		const section = entry.segments[0] ?? '';
		pagesBySection.set(section, [...(pagesBySection.get(section) ?? []), entry]);
	}
	const undeclared = [...pagesBySection.keys()].filter((section) => !Object.hasOwn(sections, section)).sort();
	return [...Object.keys(sections), ...undeclared].flatMap((section) => {
		const pages = pagesBySection.get(section);
		return pages ? [[section, pages] as [string, DocsEntry[]]] : [];
	});
}

function linkList(origin: string, title: string, links: readonly LlmsTxtLink[], urls: DocsUrls): string[] {
	return [`## ${title}`, '', ...links.map((link) => `- [${link.title}](${urls.absolute(link.path, origin)})`), ''];
}
