import type { EcoComponent } from '@ecopages/core';
import { ensurePageConfigLayouts } from '@ecopages/core/client';
import { hydrate } from '@solidjs/web';
import type { ViewPart } from '../compose-view.ts';
import { HYDRATED_ATTRIBUTE, LATE_ROOT_TRIGGER_ATTRIBUTE, type RootPayload } from '../root/root-element.ts';
import { forgetHydrationData, reopenHydration } from '../solid-internals/hydration-state.ts';
import { createServedElements } from '../solid-internals/served-data.ts';
import { holdEventsIn } from '../solid-internals/waiting-events.ts';

/**
 * A root with a trigger that is not hydrated.
 *
 * @remarks
 * It has its module URL from before its code loads, so that does not tell whether it can take events.
 */
const WAITING_ROOT = `[${LATE_ROOT_TRIGGER_ATTRIBUTE}]:not([${HYDRATED_ATTRIBUTE}])`;

/** The Page of a root, and the Layouts the server composed with it, outermost first. */
export function readPageParts(
	component: EcoComponent,
	{ props, layouts = [] }: RootPayload,
): { page: ViewPart; layouts: ViewPart[] } {
	const config = ensurePageConfigLayouts(component.config);
	const components = (config?.layoutEntries?.map((entry) => entry.component) ??
		config?.layouts ??
		[]) as EcoComponent[];
	return {
		page: { component, props },
		layouts: layouts.map((layoutProps, index) => ({ component: components[index]!, props: layoutProps })),
	};
}

type HydratedView = Parameters<typeof hydrate>[0];

/**
 * Hydrates `view` from the server HTML in `element`.
 *
 * @param prepareEvents - Runs once the events of the roots that wait are put aside.
 */
export function hydrateView(
	view: () => unknown,
	element: HTMLElement,
	renderId: string,
	prepareEvents: () => void,
): () => void {
	reopenHydration();
	holdEventsIn(WAITING_ROOT);
	prepareEvents();
	const dispose = hydrate(view as HydratedView, element, { renderId });
	forgetHydrationData(renderId);
	return dispose;
}

/**
 * Renders `view` in `element`, which is empty, with the data of the server render and the live state around it.
 *
 * @param ids.renderId - What the ids of the root start with.
 * @param ids.hydrationId - The id the view has in the root.
 */
export function renderServedView(
	view: () => unknown,
	element: HTMLElement,
	{ renderId, hydrationId }: { renderId: string; hydrationId: string },
): () => void {
	let claimAgain = () => {};
	const render = () => {
		claimAgain = createServedElements();
		return view();
	};
	reopenHydration();
	holdEventsIn(WAITING_ROOT);
	try {
		return hydrate(render as HydratedView, element, { renderId: hydrationId });
	} finally {
		claimAgain();
		forgetHydrationData(renderId);
	}
}
