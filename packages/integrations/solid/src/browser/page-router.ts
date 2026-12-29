/**
 * Where the script that hydrates roots and the one of the client router meet, whichever the browser runs first.
 *
 * @module
 */
import type { LayoutPart, ViewPart } from '../compose-view.ts';
import type { HydrateRootsOptions } from '../root/browser/hydrate-roots.ts';

/** What the client router does while a Page hydrates. */
export type PageRouter = {
	/** Composes the Page in `host` so a later navigation can keep its Layouts. */
	createPageView(host: HTMLElement, page: ViewPart, layouts: readonly LayoutPart[]): () => unknown;
};

type ImportModule = NonNullable<HydrateRootsOptions['importModule']>;

let pageRouter: PageRouter | undefined;
const waiting: (() => void)[] = [];
let importRootModule: ImportModule = (moduleUrl) => import(/* @vite-ignore */ moduleUrl);

/** Imports the module of a root as the script that hydrates roots does, which in development follows hot updates. */
export const importRoot: ImportModule = (moduleUrl) => importRootModule(moduleUrl);

export function setRootImport(importModule: ImportModule): void {
	importRootModule = importModule;
}

export function providePageRouter(router: PageRouter): void {
	pageRouter = router;
	for (const resolve of waiting.splice(0)) resolve();
}

export function getPageRouter(): PageRouter | undefined {
	return pageRouter;
}

/** Waits for the script of the client router, which a Page with its attribute always comes with. */
export function whenPageRouter(): Promise<void> {
	return pageRouter ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve));
}
