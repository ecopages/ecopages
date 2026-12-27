import {
	createLookup,
	type CollectionLoader,
	type CollectionLookup,
	type LazyCollectionComponents,
} from './lazy-collection-lookup.ts';

const lookups = new Map<string, CollectionLookup>();

/**
 * @remarks
 * React renders a Page again before it hands an error to an error boundary. That render must get the
 * rejected component: a new one would load again and suspend, so while the load keeps failing the
 * boundary would never see the error and the requests would never stop.
 */
function keepFailedUntilNavigation(dropFailed: () => void): void {
	document.addEventListener('eco:before-swap', dropFailed, { once: true });
}

/**
 * Creates the lookup that gives a Page one `React.lazy` component per collection entry.
 *
 * @remarks
 * Call it once at module level so every render of a slug receives the same
 * component type; React keeps the loaded entry and does not remount it.
 * Hydration keeps the server's HTML until the browser entry has loaded. The server has a version of its own,
 * `lazy-collection-components-server.ts`.
 *
 * There is one lookup per collection, kept in this module, which Page HMR does not replace.
 * A later call for the same collection with a new loader (a Page module
 * evaluated again by HMR or another Page sharing the collection) returns that lookup: loaded
 * entries keep their lazy type and stay on screen without the Suspense fallback, and later
 * loads use the new loader. Each loaded entry is loaded again through the new loader and
 * re-renders in place when its module changed, which is how an edited MDX file shows up;
 * a failed reload keeps the entry on screen.
 *
 * A failed load is tried again after the next client navigation or with a new loader. Until then the entry keeps throwing the same error, so
 * an error boundary receives it.
 *
 * The component suspends, so a Suspense boundary above it decides what shows
 * meanwhile. Keep the boundary at a stable position in the Page: when a client
 * navigation switches entries inside it, React holds the current content until
 * the next entry is ready instead of showing a fallback.
 */
export function createLazyCollectionComponents(loadComponent: CollectionLoader): LazyCollectionComponents {
	const existing = lookups.get(loadComponent.collection);
	if (existing?.loader === loadComponent) return existing;
	if (existing) {
		existing.loader = loadComponent;
		existing.refresh();
		return existing;
	}
	const created = createLookup(loadComponent, keepFailedUntilNavigation);
	lookups.set(loadComponent.collection, created);
	return created;
}
