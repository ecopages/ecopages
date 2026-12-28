import { composeView, renderPart } from '../compose-view.ts';
import { hydrateRoots, type HydratableRoot, type HydrateRootsOptions } from '../root/browser/hydrate-roots.ts';
import { LATE_ROOT_TRIGGER_ATTRIBUTE, ROUTER_ATTRIBUTE } from '../root/root-element.ts';
import { loadLazyModules } from '../solid-internals/hydration-state.ts';
import { recordNewRoots, returnEvents } from '../solid-internals/waiting-events.ts';
import { BOOTSTRAP_SCRIPT_ID } from '../solid.constants.ts';
import { flushBetweenReplays } from './flush-replays.ts';
import { createServerChildren } from './foreign-boundary.ts';
import { hydrateView, readPageParts } from './hydrate-view.ts';
import { getPageRouter, importRoot, setRootImport, whenPageRouter } from './page-router.ts';

function createView({ host, root, component }: HydratableRoot): () => unknown {
	const { props, hasChildren } = root.payload;
	if (root.kind === 'component') {
		const readChildren = hasChildren && createServerChildren();
		return () => renderPart({ component, props }, readChildren);
	}
	const { page, layouts } = readPageParts(component, root.payload);
	const router = host.hasAttribute(ROUTER_ATTRIBUTE) ? getPageRouter() : undefined;
	return router ? router.createPageView(host, page, layouts) : composeView(page, layouts);
}

/** Hydrates the Solid roots of the document; see {@link hydrateRoots}. */
export function hydrateSolidRoots(importModule?: HydrateRootsOptions['importModule']): ReturnType<typeof hydrateRoots> {
	if (importModule) setRootImport(importModule);
	return hydrateRoots({
		scriptId: BOOTSTRAP_SCRIPT_ID,
		framework: 'Solid',
		importModule: importRoot,
		recordEvents: recordNewRoots,
		prepare: async ({ host, root }) => {
			await Promise.all([
				loadLazyModules(root.renderId),
				host.hasAttribute(ROUTER_ATTRIBUTE) ? whenPageRouter() : undefined,
			]);
		},
		hydrate: (loaded) => {
			const { host, root } = loaded;
			const dispose = hydrateView(createView(loaded), host, root.renderId, () => returnEvents(host));
			const trigger = host.getAttribute(LATE_ROOT_TRIGGER_ATTRIBUTE);
			if (trigger !== null) flushBetweenReplays(trigger);
			return dispose;
		},
	});
}
