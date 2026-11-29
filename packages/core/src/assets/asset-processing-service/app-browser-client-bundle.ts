/**
 * Grouped Rolldown id for app-wide island, lazy-entry, and page client scripts.
 *
 * @remarks
 * One multi-entry browser build uses this id so a module imported by two
 * entries is one chunk under one URL. Native ESM then gives one instance.
 * A script joins it as a file entry with `groupedBundle: { id, entryName }`; the build takes the file itself as
 * the entry, so an entry never imports its module through a stub.
 */
export const APP_BROWSER_CLIENT_BUNDLE_ID = 'ecopages-app-browser-client';
