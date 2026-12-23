import type { EcoComponent } from '@ecopages/core';
import { hydrate } from '@solidjs/web';
import { hydrateRoots, type HydratableRoot } from '../root/browser/hydrate-roots.ts';
import { composeView, renderPart } from '../compose-view.ts';
import { forgetHydrationData, reopenHydration } from '../solid-internals/hydration-state.ts';
import { BOOTSTRAP_SCRIPT_ID } from '../solid.constants.ts';

function createView({ root, component }: HydratableRoot): () => unknown {
	const { props, layouts = [] } = root.payload;
	if (root.kind === 'component') return () => renderPart({ component, props });
	const { config } = component;
	const components = (config?.layoutEntries?.map((entry) => entry.component) ??
		config?.layouts ??
		[]) as EcoComponent[];
	return composeView(
		{ component, props },
		layouts.map((layoutProps, index) => ({ component: components[index]!, props: layoutProps })),
	);
}

hydrateRoots({
	scriptId: BOOTSTRAP_SCRIPT_ID,
	framework: 'Solid',
	hydrate: (loaded) => {
		reopenHydration();
		const dispose = hydrate(createView(loaded) as Parameters<typeof hydrate>[0], loaded.host, {
			renderId: loaded.root.renderId,
		});
		forgetHydrationData(loaded.root.renderId);
		return dispose;
	},
});
