import { path } from '@ecopages/file-system/path';
import { contentHash } from '../../utils/content-hash.ts';
import type { SourceKeys } from '../../utils/source-key.ts';
import { getAssetDependencyKey } from './asset-dependency-keys.ts';
import type { AssetDefinition, ProcessedAsset } from './assets.types.ts';

/**
 * A processed asset whose output path is relative to the build output directory, so the record survives a move. Its
 * sources are source keys already.
 */
export type LedgerProcessedAsset = ProcessedAsset;

/** The browser file of a module an `import()` loads, and the files it imports statically, as public URLs. */
export type BrowserImport = { url: string; imports: string[] };

export type LedgerEntry = { key: string; asset: LedgerProcessedAsset };

/** The portable form of a {@link ProcessedAssetLedger}. */
export type SerializedProcessedAssetLedger = {
	entries: LedgerEntry[];
	/** Every file the app-wide browser build emitted, chunks included; absent when no browser build ran. */
	browserOutputs?: string[];
	browserBuildId?: string;
	/** The browser file of each import the app-wide browser build exposed, by `toBrowserImportKey` key. */
	browserImports?: Record<string, BrowserImport>;
	/** The processed shell Dependencies of each route shell, by {@link ProcessedAssetLedger.recordShell} key. */
	shells?: Record<string, LedgerProcessedAsset[]>;
	/** The processed Dependencies of each packaged dependency list, by {@link ProcessedAssetLedger.recordPackaged} key. */
	packagedDependencies?: Record<string, LedgerProcessedAsset[]>;
};

/**
 * The emitted form of every dependency one production build processed or bundled, by dependency key.
 *
 * @remarks
 * `ecopages build` records here every dependency it processes, and each script the app-wide browser build
 * bundled, under the key of every dependency that declared it. It writes the record beside the server bundle;
 * `ecopages start` restores and seals it, so rendering resolves each dependency to its file in `dist/` and never
 * compiles, writes or reads the build machine's source tree. Outputs are relative to the build output directory, the
 * folder that holds `client/` and `server/`, and dependency keys and sources are source keys, so the outputs resolve
 * from the bundle a start selects, wherever it lies and whatever links lead to it, never from the app root.
 */
export class ProcessedAssetLedger {
	private readonly entries = new Map<string, LedgerProcessedAsset>();
	private readonly shells = new Map<string, ProcessedAsset[]>();
	private readonly packaged = new Map<string, ProcessedAsset[]>();
	private readonly browserImports = new Map<string, BrowserImport>();
	private browserOutputs: string[] | undefined;
	private browserIdentity: string | undefined;
	private sealed = false;
	private recordingBuild = false;

	private readonly keys: SourceKeys;
	private readonly outputDir: string;

	/** @param outputDir - The build output directory, whose `client/` holds every output the ledger records. */
	constructor(keys: SourceKeys, outputDir: string) {
		this.keys = keys;
		this.outputDir = outputDir;
	}

	/** True once `ecopages start` sealed the restored record: a dependency it does not record is an error. */
	get isSealed(): boolean {
		return this.sealed;
	}

	/** Serves every dependency from this record from now on; asset processing compiles and writes nothing. */
	seal(): void {
		this.sealed = true;
	}

	/**
	 * True while `ecopages build` renders in this process, whose record of the ledger reaches `processed-assets.json`.
	 *
	 * @remarks
	 * What only a build records, such as packaged Dependencies ({@link recordPackaged}), is recorded only then: an
	 * unsealed start would hold a record per distinct list for as long as it runs, and the Lit static-render worker
	 * renders into a ledger no file receives.
	 */
	get isRecordingBuild(): boolean {
		return this.recordingBuild;
	}

	/** Marks the start of the build's rendering in this process ({@link isRecordingBuild}). */
	beginBuildRecord(): void {
		this.recordingBuild = true;
	}

	/** Marks the end of the build's rendering in this process ({@link isRecordingBuild}). */
	endBuildRecord(): void {
		this.recordingBuild = false;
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
		this.entries.set(getAssetDependencyKey(dep, this.keys), this.toPortable(recorded));
	}

	/** @remarks The portable output names include Rolldown's content hashes, so every changed chunk can change the identity. */
	recordBrowserOutputs(filepaths: readonly string[]): void {
		this.browserOutputs = [...new Set(filepaths.map((filepath) => this.relative(filepath)))].sort();
		this.browserIdentity = contentHash(this.browserOutputs.join('\0'));
	}

	/** Records the browser file of one import, by `toBrowserImportKey` key. */
	recordBrowserImport(key: string, browserImport: BrowserImport): void {
		this.browserImports.set(key, browserImport);
	}

	lookupBrowserImport(key: string): BrowserImport | undefined {
		return this.browserImports.get(key);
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

	/** Returns a copy of the processed Dependencies recorded for one route shell. */
	lookupShell(key: string): ProcessedAsset[] | undefined {
		return this.shells.get(key)?.slice();
	}

	/**
	 * Records the processed Dependencies of one dependency list that an Integration packages into Page bundles.
	 *
	 * @remarks
	 * `key` names the list, in order, so it fixes what packaging produces. Packaging reads the stylesheet sources, which
	 * a deploy may not hold, so the build records its result and `ecopages start` replays it instead of packaging.
	 */
	recordPackaged(key: string, assets: ProcessedAsset[]): void {
		this.packaged.set(key, assets);
	}

	/** Returns a copy of the processed Dependencies recorded for one packaged dependency list. */
	lookupPackaged(key: string): ProcessedAsset[] | undefined {
		return this.packaged.get(key)?.slice();
	}

	/**
	 * Forgets the app-wide browser build and the recorded shells and packaged Dependencies, so a retried production
	 * build records only its own outputs.
	 *
	 * @remarks
	 * Recorded dependencies stay: the next build records the ones it bundles again under the same keys.
	 */
	clearBuildOutputs(): void {
		this.browserOutputs = undefined;
		this.browserIdentity = undefined;
		this.browserImports.clear();
		this.shells.clear();
		this.packaged.clear();
	}

	/** Returns the recorded asset with paths resolved against the current build output directory. */
	lookup(dep: AssetDefinition): ProcessedAsset | undefined {
		const asset = this.entries.get(getAssetDependencyKey(dep, this.keys));
		return asset ? this.toAbsolute(asset) : undefined;
	}

	/**
	 * Returns the output the build recorded for the entry built from the file `sourceKey` names, the way a build
	 * manifest is read by source file.
	 *
	 * @remarks
	 * A module several declarations name, such as an island module of two Pages, is one entry with one output
	 * whatever declared it, so a renderer that does not know the declaration still finds the URL. Only a file
	 * entry has a source file.
	 */
	lookupEntrySource(sourceKey: string): ProcessedAsset | undefined {
		for (const asset of this.entries.values()) {
			if (asset.sourceKey === sourceKey && asset.kind === 'script' && !asset.inline)
				return this.toAbsolute(asset);
		}
		return undefined;
	}

	/** Names `dep` in error messages: its source key, import path or content name. */
	describe(dep: AssetDefinition): string {
		if (dep.source === 'file') {
			return dep.filepath === undefined
				? dep.sourceKey
				: (dep.sourceKey ?? path.relative(this.keys.rootDir, dep.filepath));
		}
		if ('importPath' in dep) return dep.importPath;
		return 'name' in dep && dep.name ? `content ${dep.name}` : 'inline content';
	}

	serialize(): SerializedProcessedAssetLedger {
		const entries = [...this.entries]
			.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
			.map(([key, asset]) => ({ key, asset }));
		return {
			entries,
			...(this.browserOutputs ? { browserOutputs: [...this.browserOutputs] } : {}),
			...(this.browserIdentity !== undefined ? { browserBuildId: this.browserIdentity } : {}),
			...(this.browserImports.size > 0
				? { browserImports: Object.fromEntries([...this.browserImports].sort(([a], [b]) => (a < b ? -1 : 1))) }
				: {}),
			...(this.shells.size > 0 ? { shells: this.serializeGroups(this.shells) } : {}),
			...(this.packaged.size > 0 ? { packagedDependencies: this.serializeGroups(this.packaged) } : {}),
		};
	}

	restore(ledger: SerializedProcessedAssetLedger): void {
		this.entries.clear();
		for (const { key, asset } of ledger.entries) this.entries.set(key, asset);
		this.browserOutputs = ledger.browserOutputs && [...ledger.browserOutputs];
		this.browserIdentity = ledger.browserBuildId;
		this.browserImports.clear();
		for (const [key, value] of Object.entries(ledger.browserImports ?? {})) this.browserImports.set(key, value);
		this.restoreGroups(this.shells, ledger.shells);
		this.restoreGroups(this.packaged, ledger.packagedDependencies);
	}

	private serializeGroups(groups: Map<string, ProcessedAsset[]>): Record<string, LedgerProcessedAsset[]> {
		return Object.fromEntries(
			[...groups]
				.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
				.map(([key, assets]) => [key, assets.map((asset) => this.toPortable(asset))]),
		);
	}

	private restoreGroups(
		groups: Map<string, ProcessedAsset[]>,
		serialized: Record<string, LedgerProcessedAsset[]> | undefined,
	): void {
		groups.clear();
		for (const [key, assets] of Object.entries(serialized ?? {})) {
			groups.set(
				key,
				assets.map((asset) => this.toAbsolute(asset)),
			);
		}
	}

	private relative(filepath: string): string {
		return path.relative(this.outputDir, path.resolve(this.outputDir, filepath));
	}

	private toPortable(asset: ProcessedAsset): LedgerProcessedAsset {
		return { ...asset, filepath: asset.filepath ? this.relative(asset.filepath) : undefined };
	}

	private toAbsolute(asset: LedgerProcessedAsset): ProcessedAsset {
		return { ...asset, filepath: asset.filepath ? path.resolve(this.outputDir, asset.filepath) : undefined };
	}
}
