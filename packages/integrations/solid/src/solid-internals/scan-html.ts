/**
 * Steps through HTML the way a browser's parser does, as far as finding the end of a tag or of a `<template>` needs.
 * Each step moves forward only, so the time grows with the length of the text.
 *
 * @module
 */

/** Elements whose content is text: a tag in them is none. */
const TEXT_ELEMENTS = new Set([
	'iframe',
	'noembed',
	'noframes',
	'noscript',
	'script',
	'style',
	'textarea',
	'title',
	'xmp',
]);

type HtmlTag = { name: string; isEnd: boolean; start: number; end: number };

/** The place behind the first match of `pattern` from `from` on, or -1. */
function endOf(pattern: RegExp, text: string, from: number): number {
	pattern.lastIndex = from;
	return pattern.test(text) ? pattern.lastIndex : -1;
}

/**
 * The place behind the tag that starts at `start`, or -1 for one that does not end.
 *
 * @remarks
 * A `>` in a quoted attribute value is part of the value.
 */
function findTagEnd(text: string, start: number): number {
	let position = start;
	while (true) {
		position = endOf(/[=>]/g, text, position);
		if (position < 0 || text[position - 1] === '>') return position;
		position = endOf(/\s*/y, text, position);
		const quote = text[position];
		if (quote === '"' || quote === "'") {
			position = text.indexOf(quote, position + 1) + 1;
			if (position === 0) return -1;
		} else {
			position = endOf(/[^\s>]*/y, text, position);
		}
	}
}

/** The place behind the element whose content is text and starts at `from`, or -1 for one that does not end. */
function findTextElementEnd(text: string, name: string, from: number): number {
	const start = endOf(new RegExp(`</${name}(?=[\\s/>])`, 'gi'), text, from);
	return start < 0 ? -1 : findTagEnd(text, start);
}

/** The tag at `position`, or `undefined` where the text has none that ends. */
export function readTag(text: string, position: number): HtmlTag | undefined {
	const [, slash, name] = /^<(\/?)([a-z][^\s/>]*)/i.exec(text.slice(position, position + 64)) ?? [];
	if (!name) return undefined;
	const end = findTagEnd(text, position + slash!.length + name.length + 1);
	return end < 0 ? undefined : { name: name.toLowerCase(), isEnd: slash === '/', start: position, end };
}

/** The place behind the element whose start tag is `tag`, if its content is text, and behind the tag otherwise. */
export function skipTextContent(text: string, { name, isEnd, end }: HtmlTag): number {
	return isEnd || !TEXT_ELEMENTS.has(name) ? end : findTextElementEnd(text, name, end);
}

/** The tags of `text` from `from` on, without what comments and text elements hold. It ends at a tag with no end. */
export function* readTags(text: string, from = 0): Generator<HtmlTag> {
	let position = from;
	while ((position = text.indexOf('<', position)) >= 0) {
		const tag = readTag(text, position);
		if (tag) {
			yield tag;
			position = skipTextContent(text, tag);
		} else if (text.startsWith('<!--', position)) {
			position = endOf(/-->/g, text, position + 2);
		} else if (/^<\/?[a-z]/i.test(text.slice(position, position + 3))) {
			return;
		} else {
			position++;
		}
		if (position < 0) return;
	}
}
