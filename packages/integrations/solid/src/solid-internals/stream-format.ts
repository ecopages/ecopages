import type { LateFrame } from '@ecopages/core/integration';
import { readTag, readTags, skipTextContent } from './scan-html.ts';
import { UnsupportedSolidError } from './unsupported-solid-error.ts';

const FRAGMENT_END = '</template>';

/** The elements Solid writes around its fragments. */
const SURROUNDINGS = new Set(['base', 'link', 'meta', 'script', 'style']);

const DOCUMENT_TAIL = /(?:<\/body>)?<\/html>$/;

/** Ends the shell of a document again, which Solid keeps open until the stream ends. */
export function closeDocument(shell: string): string {
	return shell.lastIndexOf('<body') > shell.lastIndexOf('</body>') ? `${shell}</body></html>` : `${shell}</html>`;
}

/** Takes off the end of the document {@link closeDocument} already wrote. */
export function withoutDocumentTail(text: string): string {
	return text.replace(DOCUMENT_TAIL, '');
}

/** The place behind the scripts, styles and links that start at `start`. */
function skipSurroundings(text: string, start: number): number {
	let position = start;
	while (true) {
		const tag = readTag(text, position);
		if (!tag || tag.isEnd || !SURROUNDINGS.has(tag.name)) return position;
		const end = skipTextContent(text, tag);
		if (end < 0) return position;
		position = end;
	}
}

/** The place of the end tag of the `<template>` whose content starts at `position`, or -1. */
function findTemplateEnd(text: string, position: number): number {
	let depth = 1;
	for (const { name, isEnd, start } of readTags(text, position)) {
		if (name !== 'template') continue;
		depth += isEnd ? -1 : 1;
		if (depth === 0) return start;
	}
	return -1;
}

/**
 * Cuts the text Solid writes after its shell into one frame for each `<Loading>` whose content is ready.
 *
 * @remarks
 * Solid sends the content in `<template id="KEY">`, where `KEY` starts with the render id, and then a script that puts
 * it in place. Core completes the `html` of a frame, so the template stays out of it. The content can hold anything,
 * a `<template>` with such an id included, so a fragment starts only where the one before it is over.
 *
 * @throws When the text has another form, which core would send to the browser in pieces that do not work.
 */
export function readFragments(text: string, renderId: string): LateFrame[] {
	const fragmentStart = new RegExp(`<template id="${renderId.replace(/[^\w-]/g, '\\$&')}[^"]*"(?: e)?>`, 'y');
	const frames: LateFrame[] = [];
	let position = skipSurroundings(text, 0);
	if (position > 0) frames.push({ before: text.slice(0, position), html: '', after: '' });
	while (position < text.length) {
		fragmentStart.lastIndex = position;
		const before = fragmentStart.exec(text)?.[0];
		if (!before) throw new UnsupportedSolidError('streamed late content in a form @ecopages/solid does not know');
		const start = position + before.length;
		const end = findTemplateEnd(text, start);
		if (end < 0) throw new UnsupportedSolidError('streamed late content without an end');
		position = skipSurroundings(text, end + FRAGMENT_END.length);
		frames.push({ before, html: text.slice(start, end), after: text.slice(end, position) });
	}
	return frames;
}

/**
 * What the browser still needs of a fragment that core dropped: the functions and data its script holds, which Solid
 * writes once. The call that would put the content in place does nothing without its template.
 */
export function readDroppedFragment({ after }: LateFrame): string {
	return after.startsWith(FRAGMENT_END) ? after.slice(FRAGMENT_END.length) : after;
}
