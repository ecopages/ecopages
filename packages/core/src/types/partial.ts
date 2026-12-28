export const PARTIAL_ASSETS_ATTRIBUTE = 'data-eco-assets';
export const PARTIAL_DEPENDENCIES_ATTRIBUTE = 'data-eco-partial-dependencies';
export const PARTIAL_HYDRATION_ATTRIBUTE = 'data-eco-partial-hydration';

export type PartialAssets = { styles: string[]; scripts: string[] };
export type PartialData = { html: string; assets: PartialAssets };
