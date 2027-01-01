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
import { randomUUID } from 'node:crypto';
import { appLogger } from '../global/app-logger.ts';

/** An element to put around rendered content. Attribute values hold no character that needs escaping. */
export type ContentWrapper = { tag: string; attributes: Readonly<Record<string, string>> };

const TRIGGER_ATTRIBUTE = 'data-eco-trigger';
const FILE_ATTRIBUTE = 'data-eco-file';

/**
 * The tag of the wrapper. It is random, so content that names it, in an attribute or a script, cannot pass for one.
 *
 * @remarks One for the whole process, because a framework may keep each tag name it has rendered.
 * @internal
 */
export const TRIGGER_ROOT_TAG = `eco-trigger-root-${randomUUID()}`;

const WRAPPER_TAG = new RegExp(`<(/?)${TRIGGER_ROOT_TAG}([^>]*)>`, 'g');
const PLACED_TRIGGER = new RegExp(` ${TRIGGER_ATTRIBUTE}="[^"]*"`, 'g');
const NEXT_TAG = /<(!--|[!?]|\/?[a-z][^\s/>]*)/gi;
const REST_OF_TAG = /(?:[^"'>]|"[^"]*"|'[^']*')*>/y;
const HOLDS_TRIGGER = new RegExp(`^(?:[^"'>]|"[^"]*"|'[^']*')*?\\s${TRIGGER_ATTRIBUTE}=`);
const HAS_NO_BOX = /\sstyle=(["'])\s*display:\s*contents\s*;?\s*\1/i;
const LATE_CONTENT = /^<template\s[^>]+><\/template>/i;
const HIDDEN_TAGS = new Set(['base', 'link', 'meta', 'script', 'style', 'template', 'title']);
const TAGS_WITH_CONTENT = new Set(['script', 'style', 'template', 'title']);

/**
 * Whether the browser never shows an element of this name, so it cannot hold a lazy trigger.
 *
 * @internal
 */
export function isHiddenTag(tagName: string): boolean {
	return HIDDEN_TAGS.has(tagName);
}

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

/** `html` without its lazy triggers and {@link TRIGGER_ROOT_TAG} elements, keeping what is in them. */
export function removeTriggers(html: string): string {
	return html.replace(WRAPPER_TAG, '').replace(PLACED_TRIGGER, '');
}

const reported = new Set<string>();

function warnOnce(message: string): void {
	if (reported.has(message)) return;
	reported.add(message);
	appLogger.warn(message);
}

/** Warns once per Component that its trigger found its root element taken, so its lazy scripts never load. */
export function warnSharedTriggerRoot(file: string): void {
	warnOnce(
		`[ecopages] ${file} declares a lazy script, but its root element is the root of another Component with one, and an element holds one trigger. The lazy scripts of ${file} never load. Put an element around the inner Component.`,
	);
}

function readAttribute(attributes: string, name: string): string {
	return new RegExp(` ${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
}

/** The first element of some markup that can hold a trigger, or why there is none. */
export type TriggerElementSearch =
	| { insertAt: number; holdsTrigger: boolean }
	| {
			/** `late` when a framework left a mark there for content that is still to come. */
			missing: 'text' | 'late' | 'everything';
	  };

/** The offset after a hidden element whose start tag ends at `from`. Its content is no part of the search. */
function skipHiddenElement(html: string, name: string, from: number): number {
	if (!TAGS_WITH_CONTENT.has(name)) return from;
	const tag = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*>`, 'gi');
	tag.lastIndex = from;
	let depth = 1;
	for (let match = tag.exec(html); match; match = tag.exec(html)) {
		if (match[1]) depth -= 1;
		else if (name === 'template') depth += 1;
		if (depth === 0) return tag.lastIndex;
	}
	return html.length;
}

/** The offset after the comment or tag that starts at `start`, or the end of `html` when it is cut off. */
function findEnd(html: string, start: number, name: string): number {
	if (name === '!--') {
		const end = html.indexOf('-->', start + 2);
		return end < 0 ? html.length : end + 3;
	}
	const rest = new RegExp(REST_OF_TAG);
	rest.lastIndex = start + 1 + name.length;
	return rest.test(html) ? rest.lastIndex : html.length;
}

/**
 * Finds the first element between two offsets of `html` that can hold a trigger.
 *
 * @remarks
 * An element with `display: contents`, such as the host of an Island, is never visible to the browser's
 * `IntersectionObserver`, so the search goes on inside it, and past one that shows nothing, such as a `<style>`. The
 * markup may end inside a tag, as the first string of a template with a dynamic attribute does.
 */
export function findTriggerElement(html: string, from = 0, to = html.length): TriggerElementSearch {
	let position = from;
	let hasText = false;
	const nextTag = new RegExp(NEXT_TAG);
	while (position < to) {
		nextTag.lastIndex = position;
		const match = nextTag.exec(html);
		const start = match && match.index < to ? match.index : to;
		if (html.slice(position, start).trim()) hasText = true;
		if (!match || start === to) break;

		const name = match[1]!.toLowerCase();
		position = findEnd(html, start, name);
		if (/^[/!?]/.test(name) || name === TRIGGER_ROOT_TAG) continue;
		if (HIDDEN_TAGS.has(name)) {
			if (LATE_CONTENT.test(html.slice(start, position + '</template>'.length))) return { missing: 'late' };
			position = skipHiddenElement(html, name, position);
			continue;
		}
		const tag = html.slice(start, position);
		if (!HAS_NO_BOX.test(tag)) return { insertAt: nextTag.lastIndex, holdsTrigger: HOLDS_TRIGGER.test(tag) };
	}
	return { missing: hasText ? 'text' : 'everything' };
}

/** Says once that the Component in `file` returned something that no trigger can be put on. */
export function warnNoTriggerElement(file: string): void {
	warnOnce(
		`[ecopages] ${file} declares a lazy script, whose trigger needs an element, but it rendered only text or a Component of another Integration. The lazy scripts of ${file} do not load there. Put an element around what it renders.`,
	);
}

type TriggerRoot = { triggerId: string; file: string; start: number; end: number };

function readTriggerRoots(html: string, wrapperTags: RegExpExecArray[]): TriggerRoot[] {
	const roots: TriggerRoot[] = [];
	const open: TriggerRoot[] = [];
	for (const { index, 0: tag, 1: closing, 2: attributes = '' } of wrapperTags) {
		if (closing) {
			const root = open.pop();
			if (root) root.end = index;
			continue;
		}
		const root = {
			triggerId: readAttribute(attributes, TRIGGER_ATTRIBUTE),
			file: decodeURIComponent(readAttribute(attributes, FILE_ATTRIBUTE)),
			start: index + tag.length,
			end: html.length,
		};
		roots.push(root);
		open.push(root);
	}
	return roots;
}

/** Finds where each trigger goes, by offset. Of two Components with the same root element, the inner one keeps it. */
function placeTriggers(html: string, roots: TriggerRoot[]): Map<number, TriggerRoot> {
	const triggers = new Map<number, TriggerRoot>();
	for (const root of roots) {
		const { file } = root;
		const found = findTriggerElement(html, root.start, root.end);
		if ('insertAt' in found) {
			const outer = triggers.get(found.insertAt);
			if (outer) warnSharedTriggerRoot(outer.file);
			if (found.holdsTrigger) warnSharedTriggerRoot(file);
			else triggers.set(found.insertAt, root);
		} else if (found.missing === 'late') {
			throw new Error(
				`[ecopages] ${file} declares a lazy script, whose trigger needs an element, but the first thing it renders waits for content. Put an element around what it renders.`,
			);
		} else if (found.missing === 'text') {
			warnOnce(
				`[ecopages] ${file} declares a lazy script, whose trigger needs an element, but it rendered only text. The lazy scripts of ${file} do not load there. Put an element around the text.`,
			);
		}
	}
	return triggers;
}

/**
 * Takes each {@link TRIGGER_ROOT_TAG} out of `html` and puts its trigger on the first element that was in it.
 *
 * @remarks
 * Markup without one is returned as it is. React writes a comment between two text nodes, which it looks for when it
 * hydrates; it wrote none where a wrapper stood between them, so the comment is written here.
 * Solid separates texts with a comment of its own, so where a Component starts with text behind another text, Solid does
 * not claim that text when it hydrates.
 *
 * @throws When the first content of a Component is still to come, naming its file.
 * @internal
 */
export function placeLazyTriggers(html: string): string {
	if (!html.includes(`<${TRIGGER_ROOT_TAG}`)) return html;

	const wrapperTags = [...html.matchAll(WRAPPER_TAG)];
	const triggers = placeTriggers(html, readTriggerRoots(html, wrapperTags));
	const edits = [
		...wrapperTags.map(({ index, 0: tag }) => ({ start: index, end: index + tag.length, attribute: undefined })),
		...[...triggers].map(([start, { triggerId }]) => ({
			start,
			end: start,
			attribute: ` ${TRIGGER_ATTRIBUTE}="${triggerId}"`,
		})),
	].sort((left, right) => left.start - right.start);

	const parts: string[] = [];
	let last = '';
	let copied = 0;
	const add = (text: string): void => {
		parts.push(text);
		last = text.slice(-1) || last;
	};
	for (const { start, end, attribute } of edits) {
		add(html.slice(copied, start));
		copied = end;
		if (attribute) add(attribute);
		else if (!['', '>'].includes(last) && !['', '<'].includes(html.charAt(copied))) add('<!-- -->');
	}
	return `${parts.join('')}${html.slice(copied)}`;
}
