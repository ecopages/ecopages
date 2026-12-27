import type { EcoComponent } from '@ecopages/core';
import { createComponent } from '@solidjs/web';
import type { Component } from 'solid-js';

export type ViewPart = { component: EcoComponent; props?: Record<string, unknown> };

/** `onChildren` runs when the Layout reads its children. */
export type LayoutPart = ViewPart & { onChildren?: () => void };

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
 * The Page inside its Layouts, outermost first.
 *
 * @remarks
 * The server and the browser both build the tree here, since hydration finds each element by its place in it.
 */
export function composeView(page: ViewPart, layouts: readonly LayoutPart[]): () => unknown {
	return layouts.reduceRight<() => unknown>(
		(inner, layout) => () =>
			renderPart(layout, () => {
				layout.onChildren?.();
				return inner();
			}),
		() => renderPart(page),
	);
}
