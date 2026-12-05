import { ProcessedAssetLedger } from '../../assets/asset-processing-service/processed-asset-ledger.ts';
import { SourceKeys } from '../../utils/source-key.ts';

/** The runtime parts that key source files: the app's source keys and the asset ledger that shares them. */
export function createSourceKeysRuntime(rootDir: string): {
	sourceKeys: SourceKeys;
	processedAssets: ProcessedAssetLedger;
} {
	const sourceKeys = new SourceKeys(rootDir);
	return { sourceKeys, processedAssets: new ProcessedAssetLedger(sourceKeys) };
}
