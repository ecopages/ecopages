import type { EcoNavigationDirection } from './navigation-coordinator.ts';

/** Marks an entry whose page a client router showed, in the entry's Navigation API state. */
const ROUTED_PAGE_STATE = { ecoRoutedPage: true };

function isRoutedPage(entry: NavigationHistoryEntry): boolean {
	const state: unknown = entry.getState();
	return typeof state === 'object' && state !== null && 'ecoRoutedPage' in state;
}

/**
 * Records in the session history that a client router shows the page at `url`.
 *
 * @remarks
 * A forward navigation adds an entry. Any other changes the current one, and only when its URL differs, as after a
 * redirect, so the state an app keeps in the entry survives a visit to the same URL.
 */
export function commitHistoryEntry(url: URL, direction: EcoNavigationDirection): void {
	if (direction === 'forward') window.history.pushState(null, '', url.href);
	else if (url.href !== window.location.href) window.history.replaceState(null, '', url.href);
	else return;
	if (window.navigation?.currentEntry) window.navigation.updateCurrentEntry({ state: ROUTED_PAGE_STATE });
}

/**
 * Returns the URL the document was loaded at when the visitor has since gone back or forward to another entry of the
 * same document, and `null` otherwise.
 *
 * @remarks
 * Entries a client router added belong to one document, also after a reload. Going between them only changes the URL
 * and fires `popstate`, which nothing hears before a router listens. The document then shows the page of another URL.
 *
 * An entry before the loaded one was always reached by going back. A later one may also be new, pushed by a script of
 * the app, whose page is the one shown. It counts only when a router recorded it. A script that calls
 * `history.replaceState()` on such an entry clears the record, and going forward to it is then not noticed.
 *
 * `null` too in a browser without `navigation.activation`.
 */
export function findUnheardTraversal(navigation: Navigation | undefined = window.navigation): string | null {
	const loaded = navigation?.activation?.entry;
	const current = navigation?.currentEntry;
	if (!loaded || !current || loaded.key === current.key) return null;
	const wentBack = current.index < loaded.index;
	if (!wentBack && !isRoutedPage(current)) return null;
	return loaded.url ?? window.location.href;
}

let answered = false;

/**
 * Has the first router of the document answer a back or forward navigation from before it started.
 *
 * @param answer - Shows the page at the current URL, as for a `popstate`. It gets the URL of the page that is shown
 *
 * @remarks
 * Call it once the router listens for `popstate`. From then on nothing is missed, so later calls do nothing: a router
 * that starts with a page another one brought in finds the document at an entry it was not loaded for, rightly.
 */
export function answerUnheardTraversal(answer: (shownHref: string) => void): void {
	if (answered) return;
	answered = true;
	const shownHref = findUnheardTraversal();
	if (shownHref !== null) answer(shownHref);
}
