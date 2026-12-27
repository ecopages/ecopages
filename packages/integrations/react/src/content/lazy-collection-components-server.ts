import { createLookup, type CollectionLoader, type LazyCollectionComponents } from './lazy-collection-lookup.ts';

export type { LazyCollectionComponents } from './lazy-collection-lookup.ts';

/**
 * The server's `createLazyCollectionComponents`, which the `node` export condition selects.
 *
 * @remarks
 * The render waits for an entry before its HTML is sent.
 * Each call has its own lookup, so a reloaded server module graph serves no entry of the old one, and a failed
 * load is tried again by the next render. The export condition decides, not a check for `window` or `document`,
 * because Radiant's server DOM defines both and Lit's shim can define `document`.
 */
export function createLazyCollectionComponents(loadComponent: CollectionLoader): LazyCollectionComponents {
	return createLookup(loadComponent);
}
