import type { IslandComponent, IslandRoot } from './island-hydration.ts';

export type IslandRecord = {
	root: IslandRoot;
	hydrated: boolean;
	pendingComponent?: IslandComponent;
};

export type IslandHydrationRuntime = {
	hosts: WeakMap<HTMLElement, IslandRecord>;
	islandRoots: Record<string, IslandRoot>;
	/** The latest component of each `<module url>#<component ref>`, so a host that arrives later gets a hot update. */
	islandComponents: Record<string, IslandComponent>;
	observer?: MutationObserver;
	hmrModules?: Set<string>;
};

const runtime: IslandHydrationRuntime = {
	hosts: new WeakMap(),
	islandRoots: {},
	islandComponents: {},
};

export function getIslandHydrationRuntime(): IslandHydrationRuntime {
	return runtime;
}

/** @remarks A replacement host may already have registered a root for the same SSR instance ID. */
export function releaseIslandRoot(state: IslandHydrationRuntime, id: string | null, root: IslandRoot): void {
	if (id && state.islandRoots[id] === root) {
		delete state.islandRoots[id];
	}
	root.unmount();
}
