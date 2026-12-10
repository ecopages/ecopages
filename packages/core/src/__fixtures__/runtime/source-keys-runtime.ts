import { path } from '@ecopages/file-system/path';
import { ProcessedAssetLedger } from '../../assets/asset-processing-service/processed-asset-ledger.ts';
import type { AppRuntime } from '../../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { SourceKeys } from '../../utils/source-key.ts';

/**
 * The runtime parts that key source files: the app's source keys and the asset ledger that shares them, with the
 * build output in `<rootDir>/dist`.
 */
export function createSourceKeysRuntime(rootDir: string): {
	sourceKeys: SourceKeys;
	processedAssets: ProcessedAssetLedger;
} {
	const sourceKeys = new SourceKeys(rootDir);
	return { sourceKeys, processedAssets: new ProcessedAssetLedger(sourceKeys, path.join(rootDir, 'dist')) };
}

/**
 * An app runtime with the source keys and asset ledger of `rootDir` and the other `parts` a test names.
 *
 * @remarks
 * A test names only the parts the code under test reads, so a part it misses fails that test when it is read. This
 * is the one place such a partial runtime is typed as a whole.
 */
export function createPartialAppRuntime(rootDir: string, parts: Partial<AppRuntime> = {}): AppRuntime {
	return { ...createSourceKeysRuntime(rootDir), ...parts } as AppRuntime;
}

/**
 * An app config rooted at `rootDir`, with a partial runtime ({@link createPartialAppRuntime}) and the other fields a
 * test names in `config`.
 *
 * @remarks
 * As with the runtime, a test names only what the code under test reads; this is the one place the partial config is
 * typed as a whole.
 */
export function createPartialAppConfig(
	rootDir: string,
	config: Record<string, unknown> = {},
	runtime: Partial<AppRuntime> = {},
): EcoPagesAppConfig {
	return {
		rootDir,
		basePath: '',
		appRuntime: createPartialAppRuntime(rootDir, runtime),
		...config,
	} as EcoPagesAppConfig;
}
