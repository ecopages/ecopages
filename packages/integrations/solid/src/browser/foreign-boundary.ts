/**
 * What a Solid module renders in the browser in place of an Eco Component another Integration owns: the element that
 * holds its server HTML.
 *
 * @module
 */
import { isProductionRuntime, type ComponentIdentity, type EcoComponent } from '@ecopages/core';
import { getHydrationKey, getNextElement, insert } from '@solidjs/web';
import type { Component } from 'solid-js';
import { untrack } from 'solid-js';
import { OUTLET_TAG } from '../root/outlet-element.ts';
import { ROOT_TAG } from '../root/root-element.ts';
import { SOLID_PLUGIN_NAME } from '../solid.constants.ts';
import { removeMarkedChildren } from '../solid-internals/foreign-children.ts';
import { FOREIGN_SUBTREE_TAG } from '../solid-internals/foreign-subtree-tag.ts';
import { describeProps } from './describe-props.ts';

type Props = Record<string, unknown>;
type ServerSubtree = {
	html: string;
	hydrationKey: string;
	root: Element;
	/** How many Layouts with an outlet are around it. */
	depth: number;
};

const serverSubtrees = new Map<string, ServerSubtree>();
const boundaries = new Map<string, Component<Props>>();

document.addEventListener('eco:after-swap', () => {
	for (const [key, { root }] of serverSubtrees) if (!root.isConnected) serverSubtrees.delete(key);
});

function countOutlets(element: Element): number {
	let count = 0;
	for (let outlet = element.closest(OUTLET_TAG); outlet; outlet = outlet.parentElement?.closest(OUTLET_TAG) ?? null) {
		count++;
	}
	return count;
}

/** Drops the server HTML inside the first `depth` Layouts of `root`, before the client router replaces it. */
export function forgetServerSubtrees(root: Element, depth: number): void {
	for (const [key, subtree] of serverSubtrees) {
		if (subtree.root === root && subtree.depth >= depth) serverSubtrees.delete(key);
	}
}

function createElement(html = ''): HTMLElement {
	const element = document.createElement(FOREIGN_SUBTREE_TAG);
	element.style.display = 'contents';
	element.innerHTML = html;
	return element;
}

/**
 * The server HTML for these props, with children Solid renders now.
 *
 * @remarks
 * Every subtree with the same Component and props has the same server HTML except for its children, so any of them
 * gives it once its own children are out.
 */
function restoreSubtree(key: string | undefined, props: Props): HTMLElement | undefined {
	const subtree = key === undefined ? undefined : serverSubtrees.get(key);
	if (!subtree) return undefined;
	const element = createElement(subtree.html);
	if (!untrack(() => 'children' in props)) return element;
	const places = removeMarkedChildren(element, subtree.hydrationKey);
	if (!places) return undefined;
	for (const place of places) insert(place.parentNode!, () => props.children as never, place);
	return element;
}

/**
 * The element for a subtree that renders after hydration, such as in a `<Show>` that opens again.
 *
 * @remarks
 * It holds the server HTML anew. The element Solid removed is not used again, because an Integration may have emptied
 * it: React unmounts an island that leaves the document. A subtree the server never rendered with these props has no
 * HTML, and stays empty. So does one whose owner did not keep the children, or the comments around them, in its HTML.
 */
function createSubtree(key: string | undefined, id: string, props: Props): HTMLElement {
	const element = restoreSubtree(key, props);
	if (element) return element;
	if (!isProductionRuntime()) {
		console.warn(
			`[ecopages] ${id} belongs to another Integration and renders empty, because Solid cannot restore its server HTML. Either the server did not render it with these props, and props with functions or class instances cannot be compared, or it has children and its HTML does not hold them, or the comments around them.`,
		);
	}
	return createElement();
}

type FetchedSubtrees = { root: Element; elements: Map<string, { element: HTMLElement; depth: number }> };

let fetched: FetchedSubtrees | undefined;

/**
 * Runs `render` with the subtrees of `next`, a part of a fetched document, for the boundaries that render in it.
 *
 * @param root - The live root `render` adds to.
 */
export function withFetchedSubtrees<T>(root: Element, next: Element, render: () => T): T {
	const elements = new Map(
		Array.from(next.querySelectorAll<HTMLElement>(`${FOREIGN_SUBTREE_TAG}[_hk]`), (element) => [
			element.getAttribute('_hk')!,
			{ element, depth: countOutlets(element) },
		]),
	);
	fetched = { root, elements };
	try {
		return render();
	} finally {
		fetched = undefined;
	}
}

/** The element of the server with its place, or one `create` makes. */
function findSubtree(create: () => HTMLElement): { element: HTMLElement; root: Element | null; depth: number } {
	if (fetched) {
		const found = fetched.elements.get(getHydrationKey() ?? '');
		return { root: fetched.root, ...(found ?? { element: create(), depth: 0 }) };
	}
	const element = claimSubtree(create);
	return { element, root: element.closest(ROOT_TAG), depth: countOutlets(element) };
}

/** Claims the element of the server while Solid hydrates, and creates one with `create` otherwise. */
function claimSubtree(create: () => HTMLElement): HTMLElement {
	return getNextElement(create as unknown as Parameters<typeof getNextElement>[0]) as unknown as HTMLElement;
}

/**
 * Reads the children another Integration rendered for an island.
 *
 * @remarks
 * Each read while Solid hydrates claims an element, as each read on the server wrote one. A later read gets the last.
 */
export function createServerChildren(): () => HTMLElement {
	let element: HTMLElement | undefined;
	return () => (element = claimSubtree(() => element ?? createElement()));
}

/** The boundary of the Component `identity` names, the same one for each call. */
export function foreignBoundaryReference({ id }: ComponentIdentity): Component<Props> {
	let boundary = boundaries.get(id);
	if (!boundary) {
		boundary = (props) => {
			const description = untrack(() => describeProps(props));
			const key = description && `${id}\0${description}`;
			const { element, root, depth } = findSubtree(() => createSubtree(key, id, props));
			const hydrationKey = element.getAttribute('_hk');
			if (key && root && hydrationKey && !serverSubtrees.has(key)) {
				serverSubtrees.set(key, { html: element.innerHTML, hydrationKey, root, depth });
			}
			return element as never;
		};
		boundaries.set(id, boundary);
	}
	return boundary;
}

/** The boundary of an Eco Component another Integration owns, and any other value unchanged. */
export function foreignBoundary<T>(value: T): T {
	if (typeof value !== 'function') return value;
	const { config } = value as unknown as EcoComponent;
	const identity = config?.identity;
	if (!identity || (config.integration ?? identity.integration) === SOLID_PLUGIN_NAME) return value;
	return foreignBoundaryReference(identity) as T;
}

/** A module namespace whose members went through {@link foreignBoundary}. */
export function foreignBoundaryNamespace<T extends object>(namespace: T): T {
	return new Proxy(namespace, {
		get: (target, property, receiver) => foreignBoundary(Reflect.get(target, property, receiver)),
	});
}
