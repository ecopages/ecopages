export const REACT_PLUGIN_NAME = 'react';

/** React's documented prerender abort delay, used when `reactPlugin()` does not set `renderTimeoutMs`. */
export const REACT_SSR_RENDER_TIMEOUT_MS = 10_000;

/** The longest delay Node's `setTimeout` honours; a longer one fires after 1 ms instead. */
export const REACT_SSR_RENDER_TIMEOUT_MAX_MS = 2_147_483_647;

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
