import { BROWSER_BUILD_META } from '../client/navigation-attributes.ts';
import { escapeHtmlAttribute } from '../utils/html-escaping.ts';
import { findCommentEnd, isWhitespaceCode, readTagName, scanTag } from './html-tokenizer.ts';

/**
 * Writes the identity of the browser build as the first element of `<head>`.
 *
 * @remarks
 * The routers read the first identity in a document and merge none, so a copy in Page or Html markup changes nothing. It is written
 * after the Integration has finalized the document, so nothing comes before it. In a document without a `<head>` tag
 * the meta opens an implicit head. Only the markup before the head is read, so the cost does not grow with the Page.
 */
export function stampBrowserBuildMeta(html: string, browserBuildId: string): string {
	const headStart = findHeadStart(html);
	const meta = `<meta name="${BROWSER_BUILD_META}" content="${escapeHtmlAttribute(browserBuildId)}">`;
	return `${html.slice(0, headStart)}${meta}${html.slice(headStart)}`;
}

/** The offset where the content of the head starts, explicit or implicit. */
function findHeadStart(html: string): number {
	let headStart = 0;
	let index = 0;
	while (index < html.length) {
		if (isWhitespaceCode(html.charCodeAt(index))) {
			index += 1;
			continue;
		}
		if (html.startsWith('<!--', index)) {
			const commentEnd = findCommentEnd(html, index);
			if (commentEnd === -1) return headStart;
			index = commentEnd;
			continue;
		}
		const tag = html[index] === '<' ? scanTag(html, index) : null;
		if (!tag) return headStart;
		const name = readTagName(html, index + 1).toLowerCase();
		index = tag.end + 1;
		if (name === 'head') return index;
		if (name !== '!doctype' && name !== 'html') return headStart;
		headStart = index;
	}
	return headStart;
}
