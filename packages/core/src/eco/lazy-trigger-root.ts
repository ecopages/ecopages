/**
 * The element an Integration puts around the output of a Component with a lazy script, and its way to the root.
 *
 * @remarks
 * Core cannot read the output of every framework, so it cannot always put `data-eco-trigger` on the root element of a
 * Component. The Integration wraps that output in {@link TRIGGER_ROOT_TAG} instead, and once the render is markup,
 * {@link placeLazyTriggers} takes the element out and puts its trigger on the first element that was in it. No browser
 * ever gets the element.
 *
 * @module
 */
import { appLogger } from '../global/app-logger.ts';

/** An element to put around rendered content. Attribute values hold no character that needs escaping. */
export type ContentWrapper = { tag: string; attributes: Readonly<Record<string, string>> };

const TRIGGER_ATTRIBUTE = 'data-eco-trigger';
const FILE_ATTRIBUTE = 'data-eco-file';
export const TRIGGER_ROOT_TAG = 'eco-trigger-root';

const WRAPPER_TAG = new RegExp(`<(/?)${TRIGGER_ROOT_TAG}([^>]*)>`, 'g');
const NEXT_TAG = /<(!--|[!?]|\/?[a-z][^\s/>]*)/gi;
const REST_OF_TAG = /(?:[^"'>]|"[^"]*"|'[^']*')*>/y;
const HAS_NO_BOX = /\sstyle=(["'])\s*display:\s*contents\s*;?\s*\1/i;

export function createTriggerRoot(triggerId: string, file: string): ContentWrapper {
	return {
		tag: TRIGGER_ROOT_TAG,
		attributes: { [TRIGGER_ATTRIBUTE]: triggerId, [FILE_ATTRIBUTE]: encodeURIComponent(file) },
	};
}

/** Puts `element` around content that is markup already. */
export function wrapMarkup(markup: string, { tag, attributes }: ContentWrapper): string {
	const written = Object.entries(attributes).map(([name, value]) => ` ${name}="${value}"`);
	return `<${tag}${written.join('')}>${markup}</${tag}>`;
}

const reportedFiles = new Set<string>();

/** Warns once per Component that its trigger found its root element taken, so its lazy scripts never load. */
export function warnSharedTriggerRoot(file: string): void {
	if (reportedFiles.has(file)) return;
	reportedFiles.add(file);
	appLogger.warn(
		`[ecopages] ${file} declares a lazy script, but its root element is the root of another Component with one, and an element holds one trigger. The lazy scripts of ${file} never load. Put an element around the inner Component.`,
	);
}

function readAttribute(attributes: string, name: string): string {
	return new RegExp(` ${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
}

function createMissingRootError(file: string, reason: string): Error {
	return new Error(
		`[ecopages] ${file} declares a lazy script, whose trigger needs an element, but ${reason}. Put an element around what it renders.`,
	);
}

/**
 * Finds where the first element of a wrapper's content takes an attribute, or `undefined` when there is no content.
 *
 * @remarks
 * An element with `display: contents`, such as the host of an Island, is never visible to the browser's
 * `IntersectionObserver`, so the search goes on inside it. A `<template>` shows nothing either: frameworks leave one
 * where content is still to come.
 *
 * @throws When the content is text, or waits.
 */
function findRoot(html: string, from: number, file: string): { insertAt: number; tag: string } | undefined {
	let position = from;
	let depth = 0;
	let hasText = false;
	const nextTag = new RegExp(NEXT_TAG);
	nextTag.lastIndex = from;
	for (let match = nextTag.exec(html); match; match = nextTag.exec(html)) {
		if (html.slice(position, match.index).trim()) hasText = true;
		const name = match[1]!.toLowerCase();
		if (name === '!--') {
			const end = html.indexOf('-->', match.index + 2);
			if (end < 0) break;
			position = end + 3;
		} else {
			const rest = new RegExp(REST_OF_TAG);
			rest.lastIndex = nextTag.lastIndex;
			if (!rest.test(html)) break;
			position = rest.lastIndex;
			const tag = html.slice(match.index, position);
			if (name === TRIGGER_ROOT_TAG) {
				depth += 1;
			} else if (name === `/${TRIGGER_ROOT_TAG}`) {
				if (depth === 0) break;
				depth -= 1;
			} else if (name === 'template') {
				throw createMissingRootError(file, 'the first thing it renders waits for content or is a <template>');
			} else if (!/^[/!?]/.test(name) && !HAS_NO_BOX.test(tag)) {
				return { insertAt: match.index + match[0].length, tag };
			}
		}
		nextTag.lastIndex = position;
	}
	if (hasText) throw createMissingRootError(file, 'it renders only text');
	return undefined;
}

/**
 * Takes each {@link TRIGGER_ROOT_TAG} out of `html` and puts its trigger on the first element that was in it.
 *
 * @remarks
 * Markup without one is returned as it is. Of two Components with the same root element, the inner one keeps it. React
 * writes a comment between two text nodes, which it looks for when it hydrates; it wrote none where the wrapper stood
 * between them, so the comment is written here.
 *
 * @throws When a Component rendered text and no element, or its first element is still to come, naming its file.
 */
export function placeLazyTriggers(html: string): string {
	if (!html.includes(`<${TRIGGER_ROOT_TAG}`)) return html;

	const wrapperTags = [...html.matchAll(WRAPPER_TAG)];
	const triggers = new Map<number, { triggerId: string; file: string }>();
	for (const { index, 0: tag, 1: closing, 2: attributes = '' } of wrapperTags) {
		if (closing) continue;
		const triggerId = readAttribute(attributes, TRIGGER_ATTRIBUTE);
		const file = decodeURIComponent(readAttribute(attributes, FILE_ATTRIBUTE));
		const root = findRoot(html, index + tag.length, file);
		if (!root) continue;
		if (root.tag.includes(` ${TRIGGER_ATTRIBUTE}=`)) {
			warnSharedTriggerRoot(file);
			continue;
		}
		const outer = triggers.get(root.insertAt);
		if (outer) warnSharedTriggerRoot(outer.file);
		triggers.set(root.insertAt, { triggerId, file });
	}

	const edits = [
		...wrapperTags.map(({ index, 0: tag, 1: closing }) => ({ start: index, end: index + tag.length, closing })),
		...[...triggers].map(([start, { triggerId }]) => ({
			start,
			end: start,
			attribute: ` ${TRIGGER_ATTRIBUTE}="${triggerId}"`,
		})),
	].sort((left, right) => left.start - right.start);

	let placed = '';
	let copied = 0;
	for (const edit of edits) {
		placed += html.slice(copied, edit.start);
		copied = edit.end;
		if ('attribute' in edit) placed += edit.attribute;
		else if (edit.closing && /[^>]$/.test(placed) && /[^<]/.test(html.charAt(copied))) placed += '<!-- -->';
	}
	return `${placed}${html.slice(copied)}`;
}
