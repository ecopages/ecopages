import type { LateFrame } from '@ecopages/core/integration';
import { type FragmentMarks, removeMarks } from './mark-fragments.ts';
import { UnsupportedSolidError } from './unsupported-solid-error.ts';

const FRAGMENT_END = '</template>';

const FRAGMENT_START = /<template id="[^"]*"(?: e)?>$/;

const DOCUMENT_TAIL = /(?:<\/body>)?<\/html>$/;

/** Ends the shell of a document again, which Solid keeps open until the stream ends. */
export function closeDocument(shell: string): string {
	return shell.lastIndexOf('<body') > shell.lastIndexOf('</body>') ? `${shell}</body></html>` : `${shell}</html>`;
}

/** Takes off the end of the document {@link closeDocument} already wrote. */
export function withoutDocumentTail(text: string): string {
	return text.replace(DOCUMENT_TAIL, '');
}

/** The place of the mark that ends the content whose start mark is at `start`, or -1. */
function findContentEnd(text: string, start: number, marks: FragmentMarks): number {
	const either = new RegExp(`${marks.start}|${marks.end}`, 'g');
	either.lastIndex = start;
	let depth = 0;
	for (let mark = either.exec(text); mark; mark = either.exec(text)) {
		depth += mark[0] === marks.start ? 1 : -1;
		if (depth === 0) return mark.index;
	}
	return -1;
}

/**
 * Cuts the text Solid writes after its shell into one frame for each `<Loading>` whose content is ready.
 *
 * @remarks
 * Solid sends the content in `<template id="KEY">` and then a script that puts it in place. Core completes the `html`
 * of a frame, so the template stays out of it. The {@link FragmentMarks} tell where the content starts and ends, so
 * what it holds is never read.
 *
 * @throws When the marks stand in another place, which core would send to the browser in pieces that do not work.
 */
export function readFragments(text: string, marks: FragmentMarks): LateFrame[] {
	const frames: LateFrame[] = [];
	let position = 0;
	let content: { before: string; html: string } | undefined;
	while (true) {
		const start = text.indexOf(marks.start, position);
		const around = text.slice(position, start < 0 ? undefined : start);
		const before = start < 0 ? '' : FRAGMENT_START.exec(around)?.[0];
		if (before === undefined || (content && !around.startsWith(FRAGMENT_END)))
			throw new UnsupportedSolidError('streamed late content in a form @ecopages/solid does not know');
		const rest = around.slice(0, around.length - before.length);
		if (content) frames.push({ ...content, after: rest });
		else if (rest) frames.push({ before: rest, html: '', after: '' });
		if (start < 0) return frames;
		const end = findContentEnd(text, start, marks);
		if (end < 0) throw new UnsupportedSolidError('streamed late content without an end');
		content = { before, html: removeMarks(text.slice(start, end), marks) };
		position = end + marks.end.length;
	}
}

/**
 * What the browser still needs of a fragment that core dropped: the functions and data its script holds, which Solid
 * writes once. The call that would put the content in place does nothing without its template.
 */
export function readDroppedFragment({ after }: LateFrame): string {
	return after.startsWith(FRAGMENT_END) ? after.slice(FRAGMENT_END.length) : after;
}
