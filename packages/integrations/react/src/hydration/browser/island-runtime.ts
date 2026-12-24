import type { IslandComponent, IslandHydrationOptions, IslandRoot } from './island-hydration.ts';

export type IslandRecord = {
	root: IslandRoot;
	hydrated: boolean;
	/** Runs once, after the first commit of the root. */
	onHydrated?: () => void;
};

/** What development hands island hydration to give islands hot updates; see `island-hmr-setup.ts`. */
export type IslandHmr = {
	/** Imports the module a host names; `isShown` says whether a host of it is still in the document. */
	importModule: (
		options: IslandHydrationOptions,
		moduleUrl: string,
		isShown: () => boolean,
	) => Promise<Record<string, unknown>>;
	/** Applies the updates of the module to its hosts from now on. */
	takeUpdates: (options: IslandHydrationOptions, moduleUrl: string) => void;
};

export type IslandHydrationRuntime = {
	hosts: WeakMap<HTMLElement, IslandRecord>;
	islandRoots: Record<string, IslandRoot>;
	/** The latest component of each `<module url>#<component ref>`, so a host that arrives later gets a hot update. */
	islandComponents: Record<string, IslandComponent>;
	observer?: MutationObserver;
	/** Set in development only, before the bootstrap hydrates. */
	hmr?: IslandHmr;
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
