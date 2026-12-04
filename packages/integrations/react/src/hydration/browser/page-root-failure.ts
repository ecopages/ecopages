/**
 * Whether the React Page root failed and waits for a render, in development.
 *
 * @remarks
 * After an uncaught error, development keeps the Page root and puts the server HTML back (`page-hydration.ts`).
 * React Refresh retries a failed root only with the element it saw scheduled, and a root `hydrateRoot` created has
 * none, so a refresh cannot bring that root back: only a Page update, which renders into it, can. The refresh
 * handler reads this state to hand such an update to the Page update.
 *
 * Only development code imports this module: `page-hmr-setup.ts`, which hands the mark and the clear to page
 * hydration, and the refresh runtime. Both are entries of the development vendor graph, so they share one instance.
 *
 * @module
 */

let failed = false;

/** Marks the Page root as failed, once an uncaught error put its server HTML back. */
export function markPageRootFailed(): void {
	failed = true;
}

/** Clears the mark, once the Page root renders a tree or is released. */
export function clearPageRootFailure(): void {
	failed = false;
}

export function hasFailedPageRoot(): boolean {
	return failed;
}
