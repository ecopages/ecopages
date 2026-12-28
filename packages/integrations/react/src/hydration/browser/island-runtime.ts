import type { RecordedEvent, registerIslandAdapter } from '@ecopages/core/internal/client';
import type { IslandComponent, IslandHydrationOptions, IslandRoot } from './island-hydration.ts';

export type IslandRecord = {
	root: IslandRoot;
	hydrated: boolean;
	/** Settles once the root took the events made before its first commit, or its render failed. */
	ready: Promise<void>;
	/** The events made before the first commit of the root. */
	earlyEvents: RecordedEvent[];
	markReady: () => void;
	/** Puts the lazy triggers back that hydration took off the server HTML. */
	restoreTriggers: () => void;
	/** Runs once, after the first commit of the root. */
	onHydrated?: () => void;
};

/** What development hands island hydration to give islands hot updates; see `island-hmr-setup.ts`. */
export type IslandHmr = {
	/**
	 * Imports the module a host names, and applies its updates from then on. `isShown` says whether a host of the
	 * module is still in the document; the updates wait for an import that ends with one.
	 */
	importModule: (
		options: IslandHydrationOptions,
		moduleUrl: string,
		isShown: () => boolean,
	) => Promise<Record<string, unknown>>;
	/** Reports the lazy triggers whose element hydration replaced. */
	reportReplacedLazyTriggers: (triggerIds: string[]) => void;
};

export type IslandHydrationRuntime = {
	hosts: WeakMap<HTMLElement, IslandRecord>;
	/** The latest component of each `<module url>#<component ref>`, so a host that arrives later gets a hot update. */
	islandComponents: Record<string, IslandComponent>;
	islands?: ReturnType<typeof registerIslandAdapter>;
	/** Set in development only, before the bootstrap hydrates. */
	hmr?: IslandHmr;
};

const runtime: IslandHydrationRuntime = {
	hosts: new WeakMap(),
	islandComponents: {},
};

export function getIslandHydrationRuntime(): IslandHydrationRuntime {
	return runtime;
}
