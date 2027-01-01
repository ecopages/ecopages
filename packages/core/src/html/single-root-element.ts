import { FOREIGN_SUBTREE_TOKENS } from './foreign-subtree-token.ts';
import { findCommentEnd, RAW_TEXT_ELEMENTS, scanTag, VOID_ELEMENTS } from './html-tokenizer.ts';

/**
 * Each tag and comment of `html` in order, without what a comment or a raw-text element holds.
 *
 * @remarks
 * A closing tag keeps the `/` in its name, and a comment is named `!--`. `end` is the offset after the tag, or -1 for
 * a tag that never ends, and nothing follows it.
 *
 * @internal
 */
export function* readTags(html: string): Generator<{ name: string; start: number; end: number; selfClosing: boolean }> {
	const tag = /<(!--|\/?[a-z][^\s/>]*)/gi;
	for (let match = tag.exec(html); match; match = tag.exec(html)) {
		const name = match[1].toLowerCase();
		const scanned = name === '!--' ? undefined : scanTag(html, match.index);
		const end = scanned === undefined ? findCommentEnd(html, match.index) : scanned ? scanned.end + 1 : -1;
		const selfClosing = scanned?.selfClosing ?? false;
		yield { name, start: match.index, end, selfClosing };
		if (end === -1) return;
		tag.lastIndex = end;
		if (!RAW_TEXT_ELEMENTS.has(name) || selfClosing) continue;
		const closing = new RegExp(`</${name}[\\s/>]`, 'gi');
		closing.lastIndex = end;
		const close = closing.exec(html);
		if (!close) return;
		tag.lastIndex = close.index;
	}
}

/**
 * Whether `html` is exactly one root element, with nothing but whitespace around it. A Foreign Subtree token counts as
 * an element.
 *
 * @remarks
 * Only tags with the name of the root are matched up, so an end tag that HTML lets a child leave out, as in
 * `<ul><li>a<li>b</ul>`, does not count against it. A root without its own end tag is not one.
 *
 * @internal
 */
export function hasSingleRootElement(html: string): boolean {
	const markup = html.replace(FOREIGN_SUBTREE_TOKENS, '<x></x>');
	const rootStart = markup.length - markup.trimStart().length;
	let root: string | undefined;
	let depth = 0;
	for (const { name, start, end, selfClosing } of readTags(markup)) {
		if (root === undefined) {
			if (start !== rootStart || name === '!--' || name.startsWith('/')) return false;
			root = name;
		}
		if (end === -1) return false;
		if (name === `/${root}`) depth -= 1;
		else if (name !== root) continue;
		else if (!VOID_ELEMENTS.has(root) && !selfClosing) depth += 1;
		if (depth === 0) return markup.slice(end).trim().length === 0;
	}
	return false;
}
