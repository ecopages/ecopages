/**
 * What a Solid module renders in the browser in place of an Eco Component another Integration owns: the element that
 * holds its server HTML.
 *
 * @module
 */
import { isProductionRuntime, type ComponentIdentity, type EcoComponent } from '@ecopages/core';
import { getNextElement } from '@solidjs/web';
import type { Component } from 'solid-js';
import { untrack } from 'solid-js';
import { ROOT_TAG } from '../root/root-element.ts';
import { SOLID_PLUGIN_NAME } from '../solid.constants.ts';
import { FOREIGN_SUBTREE_TAG } from '../solid-internals/foreign-subtree-tag.ts';

type Props = Record<string, unknown>;
type ServerSubtree = { html: string; root: Element };

const serverSubtrees = new Map<string, ServerSubtree>();
const boundaries = new Map<string, Component<Props>>();

document.addEventListener('eco:after-swap', () => {
	for (const [key, { root }] of serverSubtrees) if (!root.isConnected) serverSubtrees.delete(key);
});

/**
 * The Component and the props a subtree was rendered with, without its children.
 *
 * @remarks
 * Props JSON cannot hold, such as an object that contains itself, leave the Component alone to name the subtree.
 */
function subtreeKey(id: string, props: Props): string {
	return untrack(() => {
		const own = Object.keys(props).filter((name) => name !== 'children');
		try {
			return `${id}\0${JSON.stringify(own.map((name) => [name, props[name]]))}`;
		} catch {
			return id;
		}
	});
}

function createElement(html = ''): HTMLElement {
	const element = document.createElement(FOREIGN_SUBTREE_TAG);
	element.style.display = 'contents';
	element.innerHTML = html;
	return element;
}

/**
 * The element for a subtree that renders after hydration, such as in a `<Show>` that opens again.
 *
 * @remarks
 * It holds the server HTML anew. The element Solid removed is not used again, because an Integration may have emptied
 * it: React unmounts an island that leaves the document. A subtree the server never rendered with these props has no
 * HTML, and stays empty.
 */
function createSubtree(key: string, id: string): HTMLElement {
	const subtree = serverSubtrees.get(key);
	if (!subtree && !isProductionRuntime()) {
		console.warn(
			`[ecopages] ${id} belongs to another Integration and has no server HTML for these props, so it renders empty. Render it on the server with the same props.`,
		);
	}
	return createElement(subtree?.html);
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
			const key = subtreeKey(id, props);
			const element = claimSubtree(() => createSubtree(key, id));
			const root = element.closest(ROOT_TAG);
			if (root && !serverSubtrees.has(key)) serverSubtrees.set(key, { html: element.innerHTML, root });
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
