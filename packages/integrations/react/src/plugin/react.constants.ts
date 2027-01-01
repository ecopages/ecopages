export const REACT_PLUGIN_NAME = 'react';

/** Functions whose top-level call the browser needs, beside the `eco.*()` options core reads: React's `dynamic()`. */
export const REACT_CLIENT_ROOT_CALLEES = ['dynamic'];

/** The bundle profile of a React Page module. */
export const REACT_PAGE_PROFILE = 'react-page';

/** The bundle profile of a React island module. */
export const REACT_ISLAND_PROFILE = 'react-island';

/**
 * The input of React's bundle profiles: the source keys of the entry and of the islands bundled with it.
 *
 * @remarks
 * Source keys, not files, so a sealed start names the profile the build keyed without locating a file.
 */
export type ReactBundleProfileInput = { entrypoint: string; groupedEntrypoints?: string[] };
