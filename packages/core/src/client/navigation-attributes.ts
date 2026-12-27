/** Shared attribute used to keep DOM elements across page navigations. */
export const ECO_PERSIST_ATTRIBUTE = 'data-eco-persist';

/**
 * Marks a head script as an Integration's global script, such as Lit's hydration support.
 *
 * @remarks
 * A client navigation loads the marked scripts of the next document before it imports that Page's modules or swaps
 * its markup, so a Component the Page imports finds the global hook it relies on already in place.
 */
export const ECO_GLOBAL_SCRIPT_ATTRIBUTE = 'data-eco-global-script';

/**
 * Holds the `href` the server rendered on a stylesheet link the HMR client refreshed.
 *
 * @remarks
 * The HMR client refreshes a stylesheet after an edit by adding a cache-busting query to its `href`, so the live
 * `href` no longer names the link of the server render. A head update keys and keeps the link by this `href` instead,
 * so the refreshed stylesheet is neither fetched again nor swapped for a cached copy of the version before the edit.
 * In development a `<style>` that holds a stylesheet of `srcDir` carries it from the server: the `href` its source is
 * served at, which the HMR client links in its place after an edit.
 */
export const ECO_HMR_HREF_ATTRIBUTE = 'data-eco-hmr-href';

/**
 * Marks the link the HMR client put in place of a `<style>` after an edit to its source.
 *
 * @remarks
 * A head update keys it as that `<style>`, so a page without the stylesheet removes it and one that has it brings its
 * own `<style>` back in its place.
 */
export const ECO_HMR_INLINE_ATTRIBUTE = 'data-eco-hmr-inline';

/** The name of the `<meta>` element that carries the identity of the browser build a document was rendered for. */
export const BROWSER_BUILD_META = 'eco-browser-build';

/** The `<meta>` that names the newest change of the source a development document can hold; see `ClientBridgeEvent.change`. */
export const DEV_CHANGE_META = 'eco-dev-change';

/** The name of the `<meta>` element that marks a development document as the answer to a request that failed. */
export const DEV_FAILED_DOCUMENT_META = 'eco-dev-failed';
