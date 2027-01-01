export const PARTIAL_ASSETS_ATTRIBUTE = 'data-eco-assets';
export const PARTIAL_DEPENDENCIES_ATTRIBUTE = 'data-eco-partial-dependencies';
export const PARTIAL_HYDRATION_ATTRIBUTE = 'data-eco-partial-hydration';
/** Marks a lazy-trigger map a partial brought, which the next client navigation removes. */
export const PARTIAL_MAP_ATTRIBUTE = 'data-eco-partial-map';
/** Dispatched on the document after a partial's lazy-trigger map is inserted. */
export const PARTIAL_MAP_EVENT = 'eco:partial-map';

/** The `type` of the inline data script that holds the map of the lazy triggers. */
export const GLOBAL_INJECTOR_MAP_TYPE = 'ecopages/global-injector-map';

export type PartialAssets = { styles: string[]; scripts: string[] };
export type PartialData = { html: string; assets: PartialAssets };
