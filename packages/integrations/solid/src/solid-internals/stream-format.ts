import type { LateFrame } from '@ecopages/core/integration';
import { UnsupportedSolidError } from './unsupported-solid-error.ts';

const FRAGMENT_END = '</template>';

/** The tags Solid writes around its fragments. */
const SURROUNDINGS =
	/^(?:<script[^>]*>(?:(?!<\/script)[\s\S])*<\/script>|<style[^>]*>(?:(?!<\/style)[\s\S])*<\/style>|<(?:link|meta|base)\b[^>]*>)*$/;

const DOCUMENT_TAIL = /(?:<\/body>)?<\/html>$/;

/** Ends the shell of a document again, which Solid keeps open until the stream ends. */
export function closeDocument(shell: string): string {
	return shell.lastIndexOf('<body') > shell.lastIndexOf('</body>') ? `${shell}</body></html>` : `${shell}</html>`;
}

/** Takes off the end of the document {@link closeDocument} already wrote. */
export function withoutDocumentTail(text: string): string {
	return text.replace(DOCUMENT_TAIL, '');
}

/**
 * Cuts the text Solid writes after its shell into one frame for each `<Loading>` whose content is ready.
 *
 * @remarks
 * Solid sends the content in `<template id="KEY">`, where `KEY` starts with the render id, and then a script that puts
 * it in place. Core completes the `html` of a frame, so the template stays out of it. Content can hold templates too;
 * the last end tag before the next fragment is the fragment's, since what follows it holds none.
 *
 * @throws When the text has another form, which core would send to the browser in pieces that do not work.
 */
export function readFragments(text: string, renderId: string): LateFrame[] {
	const starts = [
		...text.matchAll(new RegExp(`<template id="${renderId.replace(/[^\w-]/g, '\\$&')}[^"]*"(?: e)?>`, 'g')),
	];
	const frames: LateFrame[] = [];
	const lead = text.slice(0, starts[0]?.index);
	assertSurroundings(lead);
	if (lead) frames.push({ before: lead, html: '', after: '' });
	starts.forEach(({ 0: before, index }, position) => {
		const fragment = text.slice(index + before.length, starts[position + 1]?.index);
		const end = fragment.lastIndexOf(FRAGMENT_END);
		if (end < 0) throw new UnsupportedSolidError('streamed late content without an end');
		assertSurroundings(fragment.slice(end + FRAGMENT_END.length));
		frames.push({ before, html: fragment.slice(0, end), after: fragment.slice(end) });
	});
	return frames;
}

/**
 * What the browser still needs of a fragment that core dropped: the functions and data its script holds, which Solid
 * writes once. The call that would put the content in place does nothing without its template.
 */
export function readDroppedFragment({ after }: LateFrame): string {
	return after.startsWith(FRAGMENT_END) ? after.slice(FRAGMENT_END.length) : after;
}

function assertSurroundings(text: string): void {
	if (!SURROUNDINGS.test(text))
		throw new UnsupportedSolidError('streamed late content in a form @ecopages/solid does not know');
}
