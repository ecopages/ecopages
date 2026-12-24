import type { ProcessedAsset } from './asset-processing-service/index.ts';

export function buildProcessedAssetDedupeKey(asset: ProcessedAsset): string {
	return [
		asset.kind,
		asset.position ?? '',
		asset.srcUrl ?? '',
		asset.filepath ?? '',
		asset.content ?? '',
		asset.inline ? 'inline' : 'external',
		asset.excludeFromHtml ? 'excluded' : 'included',
		asset.requiredElementAttribute ?? '',
		asset.requiredElementNamesUrl ? 'named' : '',
		asset.packageRole ?? '',
		JSON.stringify(asset.attributes ?? {}),
		JSON.stringify(asset.bundledSourceKeys ?? []),
	].join('|');
}

export function dedupeProcessedAssets(assets: ProcessedAsset[]): ProcessedAsset[] {
	const unique = new Map<string, ProcessedAsset>();

	for (const asset of assets) {
		const key = buildProcessedAssetDedupeKey(asset);

		if (!unique.has(key)) {
			unique.set(key, asset);
		}
	}

	return [...unique.values()];
}
