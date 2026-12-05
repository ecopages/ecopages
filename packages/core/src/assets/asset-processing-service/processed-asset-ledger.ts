import { path } from '@ecopages/file-system/path';
import { contentHash } from '../../utils/content-hash.ts';
import { findSourceKey, resolveSourceKey, toSourceKey } from '../../utils/source-key.ts';
import { getAssetDependencyKey } from './asset-dependency-keys.ts';
import type { AssetDefinition, ProcessedAsset } from './assets.types.ts';

/**
 * A processed asset whose output path is relative to the app root and whose source paths are source keys
 * (`toSourceKey`), so the record survives a move.
 */
export type LedgerProcessedAsset = Omit<ProcessedAsset, 'filepath' | 'sourceFilepath' | 'bundledSourceFilepaths'> & {
	filepath?: string;
	sourceFilepath?: string;
	bundledSourceFilepaths?: string[];
};

export type LedgerEntry = { key: string; asset: LedgerProcessedAsset };

/** The portable form of a {@link ProcessedAssetLedger}. */
export type SerializedProcessedAssetLedger = {
	entries: LedgerEntry[];
	/** Every file the app-wide browser build emitted, chunks included; absent when no browser build ran. */
	browserOutputs?: string[];
	browserBuildId?: string;
	/** The processed shell Dependencies of each route shell, by {@link ProcessedAssetLedger.recordShell} key. */
	shells?: Record<string, LedgerProcessedAsset[]>;
};

/**
 * The emitted form of every dependency one production build processed or bundled, by dependency key.
 *
 * @remarks
 * `ecopages build` records here every dependency it processes, and each script the app-wide browser build
 * bundled, under the key of every dependency that declared it. It writes the record beside the server bundle;
 * `ecopages start` restores and seals it, so rendering resolves each dependency to its file in `dist/` and never
 * compiles, writes or reads the build machine's source tree. Outputs are relative to the app root, and keys and
 * source paths are source keys (`toSourceKey`), which lets the deployed folder sit at any location and depth.
 */
export class ProcessedAssetLedger {
	private readonly entries = new Map<string, LedgerProcessedAsset>();
	private readonly shells = new Map<string, ProcessedAsset[]>();
	private browserOutputs: string[] | undefined;
	private browserIdentity: string | undefined;
	private sealed = false;

	private readonly rootDir: string;

	constructor(rootDir: string) {
		this.rootDir = rootDir;
	}

	/** True once `ecopages start` sealed the restored record: a dependency it does not record is an error. */
	get isSealed(): boolean {
		return this.sealed;
	}

	/** Serves every dependency from this record from now on; asset processing compiles and writes nothing. */
	seal(): void {
		this.sealed = true;
	}

	/** True once the app-wide browser build recorded its outputs, in this process or in the restored build. */
	get hasBrowserBuild(): boolean {
		return this.browserOutputs !== undefined;
	}

	get browserBuildId(): string | undefined {
		return this.browserIdentity;
	}

	/**
	 * @remarks
	 * An inline asset carries its content and no file reaches `dist/`, so its `filepath` is not recorded.
	 */
	record(dep: AssetDefinition, asset: ProcessedAsset): void {
		const recorded = asset.inline ? { ...asset, filepath: undefined } : asset;
		this.entries.set(getAssetDependencyKey(dep, this.rootDir), this.toPortable(recorded));
	}

	/** @remarks The portable output names include Rolldown's content hashes, so every changed chunk can change the identity. */
	recordBrowserOutputs(filepaths: readonly string[]): void {
		this.browserOutputs = [...new Set(filepaths.map((filepath) => this.relative(filepath)))].sort();
		this.browserIdentity = contentHash(this.browserOutputs.join('\0'));
	}

	/**
	 * Records the processed Dependencies of one route shell: its Html template, Layouts and Page.
	 *
	 * @remarks
	 * `key` names the Page and Html template, which fix the shell. The build records each shell the first time it
	 * prepares a route of that Page, and every later preparation, in the build or in `ecopages start`, reads it.
	 */
	recordShell(key: string, assets: ProcessedAsset[]): void {
		this.shells.set(key, assets);
	}

	/** Returns the processed Dependencies recorded for one route shell. */
	lookupShell(key: string): ProcessedAsset[] | undefined {
		return this.shells.get(key);
	}

	/**
	 * Forgets the app-wide browser build and the recorded shells, so a retried production build records only its
	 * own outputs.
	 *
	 * @remarks
	 * Recorded dependencies stay: the next build records the ones it bundles again under the same keys.
	 */
	clearBuildOutputs(): void {
		this.browserOutputs = undefined;
		this.browserIdentity = undefined;
		this.shells.clear();
	}

	/** Returns the recorded asset with paths resolved against the current app root. */
	lookup(dep: AssetDefinition): ProcessedAsset | undefined {
		const asset = this.entries.get(getAssetDependencyKey(dep, this.rootDir));
		return asset ? this.toAbsolute(asset) : undefined;
	}

	/**
	 * Returns the output the build recorded for the entry built from `filepath`, the way a build manifest is read
	 * by source file.
	 *
	 * @remarks
	 * A module several declarations name, such as an island module of two Pages, is one entry with one output
	 * whatever declared it, so a renderer that does not know the declaration still finds the URL. Only a file
	 * entry has a source file.
	 */
	lookupEntrySource(filepath: string): ProcessedAsset | undefined {
		const source = findSourceKey(this.rootDir, filepath);
		if (source === undefined) return undefined;
		for (const asset of this.entries.values()) {
			if (asset.sourceFilepath === source && asset.kind === 'script' && !asset.inline)
				return this.toAbsolute(asset);
		}
		return undefined;
	}

	/** Names `dep` in error messages: its app-root relative file, import path or content name. */
	describe(dep: AssetDefinition): string {
		if ('filepath' in dep) return this.relative(dep.filepath);
		if ('importPath' in dep) return dep.importPath;
		return 'name' in dep && dep.name ? `content ${dep.name}` : 'inline content';
	}

	serialize(): SerializedProcessedAssetLedger {
		const entries = [...this.entries]
			.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
			.map(([key, asset]) => ({ key, asset }));
		const shells = Object.fromEntries(
			[...this.shells]
				.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
				.map(([key, assets]) => [key, assets.map((asset) => this.toPortable(asset))]),
		);
		return {
			entries,
			...(this.browserOutputs ? { browserOutputs: [...this.browserOutputs] } : {}),
			...(this.browserIdentity !== undefined ? { browserBuildId: this.browserIdentity } : {}),
			...(this.shells.size > 0 ? { shells } : {}),
		};
	}

	restore(ledger: SerializedProcessedAssetLedger): void {
		this.entries.clear();
		for (const { key, asset } of ledger.entries) this.entries.set(key, asset);
		this.browserOutputs = ledger.browserOutputs && [...ledger.browserOutputs];
		this.browserIdentity = ledger.browserBuildId;
		this.shells.clear();
		for (const [key, assets] of Object.entries(ledger.shells ?? {})) {
			this.shells.set(
				key,
				assets.map((asset) => this.toAbsolute(asset)),
			);
		}
	}

	private relative(filepath: string): string {
		return path.relative(this.rootDir, path.resolve(this.rootDir, filepath));
	}

	private toPortable(asset: ProcessedAsset): LedgerProcessedAsset {
		return {
			...asset,
			filepath: asset.filepath ? this.relative(asset.filepath) : undefined,
			sourceFilepath: asset.sourceFilepath ? toSourceKey(this.rootDir, asset.sourceFilepath) : undefined,
			bundledSourceFilepaths: asset.bundledSourceFilepaths?.map((filepath) =>
				toSourceKey(this.rootDir, filepath),
			),
		};
	}

	private toAbsolute(asset: LedgerProcessedAsset): ProcessedAsset {
		const resolve = (filepath: string) => path.resolve(this.rootDir, filepath);
		return {
			...asset,
			filepath: asset.filepath ? resolve(asset.filepath) : undefined,
			sourceFilepath: asset.sourceFilepath ? resolveSourceKey(this.rootDir, asset.sourceFilepath) : undefined,
			bundledSourceFilepaths: asset.bundledSourceFilepaths?.map((key) => resolveSourceKey(this.rootDir, key)),
		};
	}
}
