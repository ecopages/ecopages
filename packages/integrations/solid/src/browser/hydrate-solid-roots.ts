import type { EcoComponent } from '@ecopages/core';
import { ensurePageConfigLayouts } from '@ecopages/core/client';
import { hydrate } from '@solidjs/web';
import { hydrateRoots, type HydratableRoot, type HydrateRootsOptions } from '../root/browser/hydrate-roots.ts';
import { composeView, renderPart } from '../compose-view.ts';
import { flushBetweenReplays } from './flush-replays.ts';
import { createServerChildren } from './foreign-boundary.ts';
import { forgetHydrationData, loadLazyModules, reopenHydration } from '../solid-internals/hydration-state.ts';
import { HYDRATED_ATTRIBUTE, LATE_ROOT_TRIGGER_ATTRIBUTE } from '../root/root-element.ts';
import { holdEventsIn, recordNewRoots, returnEvents } from '../solid-internals/waiting-events.ts';
import { BOOTSTRAP_SCRIPT_ID } from '../solid.constants.ts';

/**
 * A root with a trigger that is not hydrated.
 *
 * @remarks
 * It has its module URL from before its code loads, so that does not tell whether it can take events.
 */
const WAITING_ROOT = `[${LATE_ROOT_TRIGGER_ATTRIBUTE}]:not([${HYDRATED_ATTRIBUTE}])`;

function createView({ root, component }: HydratableRoot): () => unknown {
	const { props, layouts = [], hasChildren } = root.payload;
	if (root.kind === 'component') {
		const readChildren = hasChildren && createServerChildren();
		return () => renderPart({ component, props }, readChildren);
	}
	const config = ensurePageConfigLayouts(component.config);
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
		recordEvents: recordNewRoots,
		prepare: ({ root }) => loadLazyModules(root.renderId),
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
