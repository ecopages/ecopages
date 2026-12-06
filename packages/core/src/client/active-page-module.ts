let activePageModule: string | undefined;

/**
 * Records the module URL of the Page the document shows.
 *
 * @remarks
 * Page bootstraps and routers call it on every hydration and navigation, in production too; only the HMR runtime
 * reads it, to reload the current Page when its own module changes.
 */
export function setActivePageModule(url: string | undefined): void {
	activePageModule = url;
}

export function getActivePageModule(): string | undefined {
	return activePageModule;
}
