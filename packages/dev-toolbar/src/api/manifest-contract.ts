/**
 * Browser-local mirror of `@ecopages/core/dev-client`.
 *
 * @remarks `manifest-contract.test.ts` checks the mirror against core's contract.
 */
export const DEV_MANIFEST_ELEMENT_ID = '__ECO_DEV_MANIFEST__';

export type DevManifestAsset = {
	srcUrl?: string;
	kind: 'script' | 'stylesheet';
	packageRole?: string;
	inline?: boolean;
};

export type DevManifestPageBrowserGraph = {
	entryAssets: DevManifestAsset[];
	chunkAssets: DevManifestAsset[];
};

export type EcoDevManifest = {
	route: string;
	integration?: string;
	pageBrowserGraph?: DevManifestPageBrowserGraph;
	vendorUrls: string[];
	devTransformUrls: string[];
};
