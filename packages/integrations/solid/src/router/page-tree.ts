import type { EcoComponent } from '@ecopages/core';
import { createComponent } from '@solidjs/web';
import { type Component, createSignal, flush, getOwner, onCleanup, type Owner, runWithOwner } from 'solid-js';
import { renderOutlet, renderPart, type ViewPart } from '../compose-view.ts';
import { OUTLET_ATTRIBUTE, OUTLET_TAG } from '../root/outlet-element.ts';

type Props = Record<string, unknown>;

/** One place where a Layout shows its children. */
type Outlet = {
	id: string;
	/** Where the children render, so the next Page reads the context of the Layouts around it. */
	owner: Owner | null;
	/** Disposes the content and leaves the element to {@link PageTree.replace}. */
	clear(): void;
	/** Takes over what disposes the new content. */
	hold(dispose: () => void): void;
};

type Tier = {
	component: EcoComponent;
	/** What an outlet that opens from now on renders. */
	content: () => unknown;
	outlets: Set<Outlet>;
	readProps(): Props;
	setProps(props: Props): void;
};

/** Renders `view` in the empty `element`, and returns what disposes it. */
export type RenderContent = (view: () => unknown, element: HTMLElement, hydrationId: string) => () => void;

/** The outlet of a kept Layout, and its element in the next document. */
type SharedOutlet = { kept: number; outlet: Outlet; next: HTMLElement };

/**
 * Props that follow `read`, with the children of the Layout.
 *
 * @remarks
 * `merge` of Solid takes a function too, but it creates an owner, which shifts the hydration ids from those of the server.
 */
function createLiveProps(read: () => Props, readChildren: () => unknown): Props {
	const children = {
		get children() {
			return readChildren();
		},
	} as Props;
	return new Proxy(children, {
		get: (target, key) => (key in target ? Reflect.get(target, key) : read()[key as string]),
		has: (target, key) => key in target || key in read(),
		ownKeys: (target) => [...new Set([...Reflect.ownKeys(read()), ...Reflect.ownKeys(target)])],
		getOwnPropertyDescriptor: (target, key) =>
			key in target
				? Reflect.getOwnPropertyDescriptor(target, key)
				: key in read()
					? { configurable: true, enumerable: true, get: () => read()[key as string] }
					: undefined,
	});
}

function createTier({ component, props = {} }: ViewPart): Tier {
	const [readProps, setProps] = createSignal<Props>(props);
	let written = JSON.stringify(props);
	return {
		component,
		content: () => undefined,
		outlets: new Set(),
		readProps,
		setProps: (next) => {
			const text = JSON.stringify(next);
			if (text === written) return;
			written = text;
			setProps(() => next);
		},
	};
}

function renderTierOutlet(tier: Tier, depth: number): unknown {
	const [isOpen, setOpen] = createSignal(true);
	let dispose: (() => void) | undefined;
	const release = () => {
		dispose?.();
		dispose = undefined;
	};
	return renderOutlet(
		depth,
		() => (isOpen() ? tier.content() : undefined),
		(id) => {
			const outlet: Outlet = {
				id,
				owner: getOwner(),
				clear: () => {
					release();
					setOpen(false);
				},
				hold: (next) => (dispose = next),
			};
			tier.outlets.add(outlet);
			onCleanup(() => {
				tier.outlets.delete(outlet);
				release();
			});
		},
	);
}

function findOutlets(root: Element, depth: number): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(`${OUTLET_TAG}[${OUTLET_ATTRIBUTE}^="${depth}:"]`)];
}

/**
 * A Page in its Layouts whose content the client router can replace, outlet by outlet.
 *
 * @remarks
 * A Layout is kept while consecutive Pages pass the same function at the same place: a Layout module has one URL, so
 * every Page that imports it gets the same function.
 */
export class PageTree {
	private readonly tiers: Tier[] = [];

	/** Renders the Page in `layouts`, inside the Layouts that are kept. */
	createView(page: ViewPart, layouts: readonly ViewPart[], kept = 0): () => unknown {
		this.tiers.splice(kept);
		const view = layouts.reduceRight<() => unknown>(
			(inner, layout, index) => {
				const tier = createTier(layout);
				tier.content = inner;
				this.tiers[kept + index] = tier;
				return () =>
					createComponent(
						tier.component as unknown as Component<Props>,
						createLiveProps(tier.readProps, () => renderTierOutlet(tier, kept + index)),
					);
			},
			() => renderPart(page),
		);
		const parent = this.tiers[kept - 1];
		if (parent) parent.content = view;
		return view;
	}

	/**
	 * Finds the innermost Layout both Pages share that shows its children in one place.
	 *
	 * @remarks
	 * A Layout that hides its children, or shows them twice, has no place for the server HTML of the next Page, so the
	 * one around it is tried.
	 */
	findShared(layouts: readonly EcoComponent[], live: Element, next: Element): SharedOutlet | undefined {
		let kept = 0;
		while (kept < layouts.length && this.tiers[kept]?.component === layouts[kept]) kept++;
		for (; kept > 0; kept--) {
			const [outlet, ...others] = this.tiers[kept - 1]!.outlets;
			const liveElements = findOutlets(live, kept - 1);
			const nextElements = findOutlets(next, kept - 1);
			if (!outlet || others.length > 0 || liveElements.length !== 1 || nextElements.length !== 1) continue;
			if (liveElements[0]!.getAttribute(OUTLET_ATTRIBUTE) !== `${kept - 1}:${outlet.id}`) continue;
			return { kept, outlet, next: nextElements[0]! };
		}
		return undefined;
	}

	/**
	 * Gives the kept Layouts their new props, and renders the next Page where the last of them shows its children.
	 *
	 * @remarks
	 * New props can move the children to another place of the Layout, so the outlet is looked up again once they apply.
	 * Until then the Layout has no content, or it would render the Page there without the server's data. A Layout that no
	 * longer shows its children renders the Page when it does again.
	 *
	 * @param host - The live root.
	 * @returns The element that shows the Page, or `host` when none does.
	 * @throws When the Layout now shows its children more than once, and the server's data serves one place.
	 */
	replace(
		{ kept, outlet, next }: SharedOutlet,
		host: Element,
		page: ViewPart,
		layouts: readonly ViewPart[],
		render: RenderContent,
	): Element {
		const tier = this.tiers[kept - 1]!;
		outlet.clear();
		tier.content = () => undefined;
		for (const [index, { setProps }] of this.tiers.slice(0, kept).entries()) setProps(layouts[index]!.props ?? {});
		flush();
		const view = this.createView(page, layouts.slice(kept), kept);
		const [current, ...others] = tier.outlets;
		if (others.length > 0) throw new Error('A Layout shows its children in more than one place.');
		const live = findOutlets(host, kept - 1).find(
			(element) => element.getAttribute(OUTLET_ATTRIBUTE) === `${kept - 1}:${current?.id}`,
		);
		if (!current || !live) return host;
		current.clear();
		flush();
		live.replaceChildren();
		const hydrationId = next.getAttribute(OUTLET_ATTRIBUTE)!.slice(`${kept - 1}:`.length);
		runWithOwner(current.owner, () => current.hold(render(view, live, hydrationId)));
		return live;
	}
}
