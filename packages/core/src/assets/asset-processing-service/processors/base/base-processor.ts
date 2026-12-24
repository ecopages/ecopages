import { path } from '@ecopages/file-system/path';
import { RESOLVED_ASSETS_DIR } from '../../../../constants.ts';
import type { EcoPagesAppConfig } from '../../../../config/internal-types.ts';
import { contentHash } from '../../../../utils/content-hash.ts';
import { requireAppRuntime } from '../../../../utils/app-runtime.ts';
import { isDevelopmentRuntime, isProductionRuntime } from '../../../../utils/runtime.ts';
import type { SourceKeys } from '../../../../utils/source-key.ts';
import type { BaseAsset, ProcessedAsset } from '../../assets.types.ts';

/** `dep` with the files its processing inlined added to its bundled sources, so an edit to one evicts the asset. */
export function withBundledSources<T extends BaseAsset>(dep: T, files: readonly string[]): T {
	return files.length > 0
		? { ...dep, bundledSourceFilepaths: [...(dep.bundledSourceFilepaths ?? []), ...files] }
		: dep;
}

export abstract class BaseProcessor<T extends BaseAsset> {
	protected appConfig: EcoPagesAppConfig;

	constructor({ appConfig }: { appConfig: EcoPagesAppConfig }) {
		this.appConfig = appConfig;
	}

	get isDevelopment(): boolean {
		return isDevelopmentRuntime();
	}

	get isProduction(): boolean {
		return isProductionRuntime();
	}

	abstract process(dep: T): Promise<ProcessedAsset>;

	protected getAssetsDir(): string {
		return path.join(this.appConfig.absolutePaths.distDir, RESOLVED_ASSETS_DIR);
	}

	protected get sourceKeys(): SourceKeys {
		return requireAppRuntime(this.appConfig).sourceKeys;
	}

	/**
	 * The source keys of `filePaths`, or `undefined` for none.
	 *
	 * @remarks
	 * A bundled file outside the app root and outside every named package has no key, so it is left out: no build
	 * records it, and no edit to it invalidates the asset.
	 */
	protected toSourceKeys(filePaths: readonly string[] | undefined): string[] | undefined {
		const keys = (filePaths ?? []).flatMap((filePath) => this.sourceKeys.find(filePath) ?? []);
		return keys.length > 0 ? [...new Set(keys)] : undefined;
	}

	protected generateHash(content: string): string {
		return BigInt(`0x${contentHash(content, 16)}`).toString(10);
	}
}
