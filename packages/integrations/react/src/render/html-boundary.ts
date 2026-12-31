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

/** Elements whose content the browser reads as text, or, for `noscript`, never renders once React runs. */
const TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'xmp', 'noembed', 'noframes']);

/** The offset after the `>` that ends a tag, past any `>` in a quoted attribute, or -1 when the tag never ends. */
function findTagEnd(html: string, from: number): number {
	const boundary = /=\s*(?:(["'])|[^\s>]*)|>/g;
	boundary.lastIndex = from;
	for (let match = boundary.exec(html); match; match = boundary.exec(html)) {
		if (match[0] === '>') return boundary.lastIndex;
		if (!match[1]) continue;
		const close = html.indexOf(match[1], boundary.lastIndex);
		if (close === -1) return -1;
		boundary.lastIndex = close + 1;
	}
	return -1;
}

/** The offset after the `-->` that ends the comment at `from`, or -1 when it never ends. */
function findCommentEnd(html: string, from: number): number {
	const close = html.indexOf('-->', from + 2);
	return close === -1 ? -1 : close + 3;
}

/**
 * Each tag and comment of `html` in order, without what a comment or an element of {@link TEXT_TAGS} holds.
 *
 * @remarks
 * A closing tag keeps the `/` in its name, and a comment is named `!--`. `end` is -1 for a tag that never ends, and
 * nothing follows it.
 */
function* readTags(html: string): Generator<{ name: string; start: number; end: number }> {
	const tag = /<(!--|\/?[a-z][^\s/>]*)/gi;
	for (let match = tag.exec(html); match; match = tag.exec(html)) {
		const name = match[1].toLowerCase();
		const end = name === '!--' ? findCommentEnd(html, match.index) : findTagEnd(html, tag.lastIndex);
		yield { name, start: match.index, end };
		if (end === -1) return;
		tag.lastIndex = end;
		if (!TEXT_TAGS.has(name) || html[end - 2] === '/') continue;
		const closing = new RegExp(`</${name}[\\s/>]`, 'gi');
		closing.lastIndex = end;
		const close = closing.exec(html);
		if (!close) return;
		tag.lastIndex = close.index;
	}
}

/**
 * Returns true when HTML contains exactly one root element node, with nothing but whitespace around it.
 *
 * Used by component-level React rendering to decide whether root attributes can
 * be attached safely without introducing synthetic wrapper nodes.
 */
export function hasSingleRootElement(html: string): boolean {
	const rootStart = html.length - html.trimStart().length;
	let depth = 0;
	for (const { name, start, end } of readTags(html)) {
		if (depth === 0 && (start !== rootStart || name === '!--' || name.startsWith('/'))) return false;
		if (name === '!--') continue;
		if (end === -1) return false;
		const isClosing = name.startsWith('/');
		const isEmpty = VOID_TAGS.has(isClosing ? name.slice(1) : name) || html[end - 2] === '/';
		if (!isEmpty) depth += isClosing ? -1 : 1;
		if (depth === 0) return html.slice(end).trim().length === 0;
	}
	return false;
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
	let templateDepth = 0;
	for (const { name } of readTags(html)) {
		if (templateDepth === 0 && (name === 'body' || name === 'html')) return true;
		if (name === '/template') templateDepth = Math.max(0, templateDepth - 1);
		if (name === 'template') templateDepth++;
	}
	return false;
}
