import type { RadiantCodeTabItem } from '@/components/code-tabs/code-tabs.script';
import { highlightToHtml, inferCodeLang } from '@ecopages/docs-kit/highlight';

/** What a `CodeTabs` page may pass: a tab as the component takes it. */
export type CodeTabSource = RadiantCodeTabItem;

/**
 * Highlights one tab with Pierre, wrapped in the figure that styles fenced blocks.
 *
 * @remarks
 * Runs on the server only. The result is a rich tab: `html` is the markup and `content` the exact source
 * the Copy button writes, so indentation and line breaks survive in both. Only inline tabs
 * are supported.
 */
export function highlightCodeTab(
	tab: Extract<RadiantCodeTabItem, { code: string }>,
): Extract<RadiantCodeTabItem, { html: string }> {
	const lang = inferCodeLang(tab);
	const html = highlightToHtml(tab.code, lang);

	return {
		id: tab.id,
		label: tab.label,
		html: `<figure data-rehype-pretty-code-figure>${html}</figure>`,
		content: tab.code,
	};
}
