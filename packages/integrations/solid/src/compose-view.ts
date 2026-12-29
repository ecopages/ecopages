import type { EcoComponent } from '@ecopages/core';
import { createComponent, Dynamic } from '@solidjs/web';
import { type Component, createMemo, getOwner } from 'solid-js';
import { OUTLET_ATTRIBUTE, OUTLET_TAG } from './root/outlet-element.ts';

export type ViewPart = { component: EcoComponent; props?: Record<string, unknown> };

/** `onChildren` runs when the Layout reads its children. */
export type LayoutPart = ViewPart & { onChildren?: () => void };

/** Renders what the Layout at `depth`, counted from the outside, gets as its children. */
export type RenderChildren = (depth: number, readContent: () => unknown) => unknown;

/** Calls an Eco Component as the Solid component it is. */
export function renderPart({ component, props }: ViewPart, readChildren?: () => unknown): unknown {
	const solidComponent = component as unknown as Component<Record<string, unknown>>;
	if (!readChildren) return createComponent(solidComponent, props ?? {});
	return createComponent(solidComponent, {
		...props,
		get children() {
			return readChildren();
		},
	});
}

/**
 * Puts the children of a Layout in an element of their own, whose content the client router can replace.
 *
 * @remarks
 * The content has an owner of its own, so its hydration ids do not depend on what the Layout renders around it, and
 * the next Page can render in place of it.
 *
 * @param onOutlet - Gets the id the content hydrates with.
 */
export function renderOutlet(depth: number, readContent: () => unknown, onOutlet?: (id: string) => void): unknown {
	let id = '';
	const content = createMemo(() => {
		id = String((getOwner() as { id?: string } | null)?.id);
		return readContent();
	});
	onOutlet?.(id);
	return createComponent(Dynamic as unknown as Component<Record<string, unknown>>, {
		component: OUTLET_TAG,
		style: 'display:contents',
		[OUTLET_ATTRIBUTE]: `${depth}:${id}`,
		get children() {
			return content();
		},
	});
}

/**
 * The Page inside its Layouts, outermost first.
 *
 * @remarks
 * The server and the browser both build the tree with the same parts, since hydration finds each element by its place
 * in it.
 */
export function composeView(
	page: ViewPart,
	layouts: readonly LayoutPart[],
	renderChildren: RenderChildren = (_depth, readContent) => readContent(),
): () => unknown {
	return layouts.reduceRight<() => unknown>(
		(inner, layout, depth) => () =>
			renderPart(layout, () => {
				layout.onChildren?.();
				return renderChildren(depth, inner);
			}),
		() => renderPart(page),
	);
}
