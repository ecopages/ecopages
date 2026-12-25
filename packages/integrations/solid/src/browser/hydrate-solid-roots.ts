import type { EcoComponent } from '@ecopages/core';
import { hydrate } from '@solidjs/web';
import { hydrateRoots, type HydratableRoot, type HydrateRootsOptions } from '../root/browser/hydrate-roots.ts';
import { composeView, renderPart } from '../compose-view.ts';
import { flushBetweenReplays } from './flush-replays.ts';
import { createServerChildren } from './foreign-boundary.ts';
import { forgetHydrationData, reopenHydration } from '../solid-internals/hydration-state.ts';
import { LATE_ROOT_TRIGGER_ATTRIBUTE, ROOT_MODULE_ATTRIBUTE, ROOT_TAG } from '../root/root-element.ts';
import { holdEventsIn, returnEvents } from '../solid-internals/waiting-events.ts';
import { BOOTSTRAP_SCRIPT_ID } from '../solid.constants.ts';

/** A root that waits for its trigger, or whose code is loading since it fired. */
const WAITING_ROOT = `${ROOT_TAG}:not([${ROOT_MODULE_ATTRIBUTE}])`;

function createView({ root, component }: HydratableRoot): () => unknown {
	const { props, layouts = [], hasChildren } = root.payload;
	if (root.kind === 'component') {
		const readChildren = hasChildren && createServerChildren();
		return () => renderPart({ component, props }, readChildren);
	}
	const { config } = component;
	const components = (config?.layoutEntries?.map((entry) => entry.component) ??
		config?.layouts ??
		[]) as EcoComponent[];
	return composeView(
		{ component, props },
		layouts.map((layoutProps, index) => ({ component: components[index]!, props: layoutProps })),
	);
}

/** Hydrates the Solid roots of the document; see {@link hydrateRoots}. */
export function hydrateSolidRoots(importModule?: HydrateRootsOptions['importModule']): ReturnType<typeof hydrateRoots> {
	return hydrateRoots({
		scriptId: BOOTSTRAP_SCRIPT_ID,
		framework: 'Solid',
		importModule,
		hydrate: (loaded) => {
			reopenHydration();
			holdEventsIn(WAITING_ROOT);
			returnEvents(loaded.host);
			const dispose = hydrate(createView(loaded) as Parameters<typeof hydrate>[0], loaded.host, {
				renderId: loaded.root.renderId,
			});
			forgetHydrationData(loaded.root.renderId);
			const trigger = loaded.host.getAttribute(LATE_ROOT_TRIGGER_ATTRIBUTE);
			if (trigger !== null) flushBetweenReplays(trigger);
			return dispose;
		},
	});
}
