const VOID_TAGS = new Set([
	'area',
	'base',
	'br',
	'col',
	'embed',
	'hr',
	'img',
	'input',
	'link',
	'meta',
	'param',
	'source',
	'track',
	'wbr',
]);

/**
 * Returns true when HTML contains exactly one root element node.
 *
 * Used by component-level React rendering to decide whether root attributes can
 * be attached safely without introducing synthetic wrapper nodes.
 */
export function hasSingleRootElement(html: string): boolean {
	const firstTagMatch = html.match(/^\s*<([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/);
	if (!firstTagMatch) {
		return false;
	}

	const firstTag = firstTagMatch[1].toLowerCase();
	const firstTagText = firstTagMatch[0];
	const firstTagStart = firstTagMatch.index ?? 0;
	const firstTagEnd = firstTagStart + firstTagText.length;
	const isSelfClosing = /\/\s*>$/.test(firstTagText);

	if (isSelfClosing || VOID_TAGS.has(firstTag)) {
		return html.slice(firstTagEnd).trim().length === 0;
	}

	const tokenRegex = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/g;
	tokenRegex.lastIndex = firstTagEnd;
	let depth = 1;

	for (let token = tokenRegex.exec(html); token; token = tokenRegex.exec(html)) {
		const tagText = token[0];
		const tagName = token[1].toLowerCase();
		const isClosing = tagText.startsWith('</');
		const tokenSelfClosing = /\/\s*>$/.test(tagText);

		if (VOID_TAGS.has(tagName) || tokenSelfClosing) {
			continue;
		}

		if (isClosing) {
			depth--;
			if (depth === 0) {
				const afterRoot = html.slice(token.index + token[0].length).trim();
				return afterRoot.length === 0;
			}
		} else {
			depth++;
		}
	}

	return false;
}

/** Elements whose content the browser reads as text, or, for `noscript`, never renders once React runs. */
const TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'xmp', 'noembed', 'noframes']);

/** The offset after the `>` that ends a tag, past any `>` in a quoted attribute, or -1 when the tag never ends. */
function findTagEnd(html: string, from: number): number {
	const boundary = /["'>]/g;
	boundary.lastIndex = from;
	for (let match = boundary.exec(html); match; match = boundary.exec(html)) {
		if (match[0] === '>') return boundary.lastIndex;
		const close = html.indexOf(match[0], boundary.lastIndex);
		if (close === -1) return -1;
		boundary.lastIndex = close + 1;
	}
	return -1;
}

/**
 * Returns true when `html`, as React rendered it, has a `<body>` or `<html>` element at any depth.
 *
 * @remarks
 * Reads each start tag once, so the time grows with the length of `html`. Escaped text, attributes, comments and the
 * content of a script, style, `noscript` or `<template>` never match. Markup keeps no trace of who wrote it, which
 * leaves two limits: a `<body>` in raw markup (`dangerouslySetInnerHTML`) matches, although the browser drops that tag,
 * and one that JSX puts in a `<template>` does not.
 */
export function rendersDocumentElement(html: string): boolean {
	const tag = /<(!--|\/?[a-z][^\s/>]*)/gi;
	let templateDepth = 0;
	for (let match = tag.exec(html); match; match = tag.exec(html)) {
		const name = match[1].toLowerCase();
		if (templateDepth === 0 && (name === 'body' || name === 'html')) return true;
		if (name === '/template') templateDepth = Math.max(0, templateDepth - 1);
		if (name === 'template') templateDepth++;

		const end = name === '!--' ? html.indexOf('-->', match.index + 2) : findTagEnd(html, tag.lastIndex);
		if (end === -1) return false;
		tag.lastIndex = end;
		if (!TEXT_TAGS.has(name) || html[end - 2] === '/') continue;
		const closing = new RegExp(`</${name}[\\s/>]`, 'gi');
		closing.lastIndex = end;
		if (!closing.test(html)) return false;
		tag.lastIndex = closing.lastIndex - 1;
	}
	return false;
}
