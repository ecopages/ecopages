import type { SourceKeys } from '../../utils/source-key.ts';
import type {
	AssetDefinition,
	FileAssetSource,
	FileScriptAsset,
	FileStylesheetAsset,
	ResolvedAssetDefinition,
} from './assets.types.ts';

type FileAsset = FileScriptAsset | FileStylesheetAsset;

/** The source key of a file asset: its own, or the key `keys` makes for its path. */
export function fileAssetSourceKey(keys: SourceKeys, asset: FileAsset): string {
	if (asset.filepath === undefined) return asset.sourceKey;
	return asset.sourceKey ?? keys.key(asset.filepath);
}

/**
 * The file a file asset's source is, to read it.
 *
 * @throws For a key-only asset whose package this process has not keyed a file of ({@link SourceKeys.resolve}).
 */
export function fileAssetPath(keys: SourceKeys, asset: FileAsset): string {
	if (asset.filepath === undefined) return keys.resolve(asset.sourceKey);
	return asset.filepath;
}

/**
 * The source of a file asset `sourceKey` names: the key, with the file when this process locates it
 * ({@link SourceKeys.locate}).
 *
 * @remarks
 * `ecopages start` locates no file of a package it never compiled, and serves such an asset by its key alone.
 */
export function locateFileAssetSource(keys: SourceKeys, sourceKey: string): FileAssetSource & { sourceKey: string } {
	const filepath = keys.locate(sourceKey);
	return filepath === undefined ? { sourceKey } : { filepath, sourceKey };
}

/** `dep` with its file and source key both set, if it is a file asset, as a Processor reads it. */
export function resolveAssetDefinition(keys: SourceKeys, dep: AssetDefinition): ResolvedAssetDefinition {
	if (dep.source !== 'file') return dep;
	return { ...dep, filepath: fileAssetPath(keys, dep), sourceKey: fileAssetSourceKey(keys, dep) };
}
