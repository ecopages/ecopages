import type { EcoComponent } from '@ecopages/core';
import { attachDeclarativeShadowRoots } from '@ecopages/core/client';
import { forgetServerSubtrees, withFetchedSubtrees } from '../browser/foreign-boundary.ts';
import { readPageParts, renderServedView } from '../browser/hydrate-view.ts';
import { importRoot } from '../browser/page-router.ts';
import type { LayoutPart, ViewPart } from '../compose-view.ts';
import { loadRootComponent } from '../root/browser/hydrate-roots.ts';
import { HYDRATED_ATTRIBUTE, readRootElement, ROOT_KIND_ATTRIBUTE, ROOT_TAG, type Root } from '../root/root-element.ts';
import { adoptHydrationData, loadLazyModules } from '../solid-internals/hydration-state.ts';
import { PageTree } from './page-tree.ts';

/** The Page of a fetched document, with its code loaded. */
export type NextPage = { document: Document; host: HTMLElement; root: Root; component: EcoComponent };

const PAGE_ROOT = `${ROOT_TAG}[${ROOT_KIND_ATTRIBUTE}="page"]`;

const findPageRoot = (doc: Document) => doc.querySelector<HTMLElement>(PAGE_ROOT);

/** Gives the live `element` the attributes of `next`, except that a hydrated root stays marked as such. */
function copyAttributes(element: Element, next: Element): void {
	for (const { name } of [...element.attributes]) {
		if (name !== HYDRATED_ATTRIBUTE && !next.hasAttribute(name)) element.removeAttribute(name);
	}
	for (const { name, value } of next.attributes) {
		if (element.getAttribute(name) !== value) element.setAttribute(name, value);
	}
}

/** The live Page, and how the next one takes its place. */
export class PageSwap {
	private live?: { host: HTMLElement; tree: PageTree };

	/** Composes a Page that hydrates, and keeps its tree for the next swap. */
	createPageView(host: HTMLElement, page: ViewPart, layouts: readonly LayoutPart[]): () => unknown {
		const tree = new PageTree();
		this.live = { host, tree };
		return tree.createView(page, layouts);
	}

	/**
	 * Loads what the Page of `document` needs to hydrate in one task.
	 *
	 * @returns `undefined` when the document has no Solid Page
	 */
	async load(document: Document): Promise<NextPage | undefined> {
		const host = findPageRoot(document);
		if (!host) return undefined;
		const root = readRootElement(host);
		const component = await loadRootComponent(root, importRoot);
		return { document, host, root, component };
	}

	/**
	 * Loads the data and the lazy modules the Page needs to render inside a Layout that stays.
	 *
	 * @returns `false` when no Layout can stay
	 */
	async prepareShared(next: NextPage): Promise<boolean> {
		if (!this.findShared(next)) return false;
		adoptHydrationData(next.host, next.root.renderId);
		await loadLazyModules(next.root.renderId);
		return true;
	}

	/**
	 * Renders the next Page in the innermost Layout both share, once {@link prepareShared} is done.
	 *
	 * @returns The element whose content changed, or `undefined` when no Layout can stay any more
	 */
	replaceShared(next: NextPage): Element | undefined {
		const shared = this.findShared(next);
		if (!shared || !this.live) return undefined;
		const { host, tree } = this.live;
		const { page, layouts } = readPageParts(next.component, next.root.payload);
		attachDeclarativeShadowRoots(next.host);
		forgetServerSubtrees(host, shared.kept);
		copyAttributes(host, next.host);
		withFetchedSubtrees(host, shared.next, () =>
			tree.replace(shared, page, layouts, (view, element, hydrationId) =>
				renderServedView(view, element, { renderId: next.root.renderId, hydrationId }),
			),
		);
		return shared.live;
	}

	/**
	 * Puts the server HTML of the next Page in place, which hydrates as the Page of a loaded document does.
	 *
	 * @remarks
	 * Between two Pages that Solid composed with all their Layouts only the root changes: the markup of the Html
	 * template around it stays. Any other pair may have another Integration's Layouts around the root.
	 *
	 * @returns The element whose content changed
	 */
	replaceAll(next: NextPage): Element {
		this.live = undefined;
		attachDeclarativeShadowRoots(next.document.body);
		const current = findPageRoot(document);
		if (current && next.root.payload.layouts && readRootElement(current).payload.layouts) {
			current.replaceWith(next.host);
			return next.host;
		}
		copyAttributes(document.body, next.document.body);
		document.body.replaceChildren(...next.document.body.childNodes);
		return document.body;
	}

	private findShared({ component, root, host }: NextPage) {
		if (!this.live?.host.isConnected || !this.live.host.hasAttribute(HYDRATED_ATTRIBUTE)) return undefined;
		const { layouts } = readPageParts(component, root.payload);
		return this.live.tree.findShared(
			layouts.map((layout) => layout.component),
			this.live.host,
			host,
		);
	}
}
