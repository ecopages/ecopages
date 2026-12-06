import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { SerializedProcessedAssetLedger } from '../assets/asset-processing-service/processed-asset-ledger.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { isPathStrictlyInside } from '../utils/path-containment.ts';
import { toRootRelativePath } from '../utils/root-relative-path.ts';
import { getServerBundleOutputPaths } from './server-bundle-deploy-manifest.ts';
import { ensureProductionBuildId } from './production-build-id.ts';

export const PRODUCTION_ASSET_LEDGER_FILENAME = 'processed-assets.json';

/** The route-shaped browser manifest earlier versions wrote instead of the asset ledger. */
const LEGACY_BROWSER_CLIENT_MANIFEST_FILENAME = 'browser-client-manifest.json';

/**
 * Everything a production build emitted for the browser, as `ecopages start` restores it.
 *
 * @remarks
 * Outputs are relative to the build output directory with POSIX separators, and sources, the keys of the HTML
 * module-script URLs included, are source keys (`SourceKeys`), so the file serves a build moved to another folder, at
 * any depth, through a link to a folder of another name or depth, or to another platform. Version 11 records the
 * linked packages the build keyed a file of (`linkedPackages`), so a sealed start lists no `node_modules`; version 10
 * keys scripts by their bundle profile instead of their plugins' names and cache keys; version 9 names outputs
 * from the build output directory instead of the app root; version 8 records the packaged Dependencies of each dependency list and the keys of project
 * paths reached through a symlink and of paths outside the root in no installed package (`pathKeys`); version 7 named each output's sources by key (`sourceKey`,
 * `bundledSourceKeys`), version 6 named them by path, and version 5 climbed out of the root.
 */
export type ProductionAssetLedgerFile = SerializedProcessedAssetLedger & {
	version: typeof PRODUCTION_ASSET_LEDGER_VERSION;
	buildId: string;
	htmlPageModuleScriptUrls: Record<string, string>;
	/** The declared keys key arithmetic would not give (`SourceKeys.declaredKeys`), so a sealed start reads no file. */
	declaredKeys: Record<string, Record<string, string>>;
	/** The path keys a sealed start could not compute without the source tree (`SourceKeys.pathKeys`). */
	pathKeys: Record<string, string>;
	/** The packages the root's `node_modules` links that the build keyed a file of (`SourceKeys.linkedPackages`). */
	linkedPackages: string[];
};

const PRODUCTION_ASSET_LEDGER_VERSION = 11;

function getLedgerPath(appConfig: EcoPagesAppConfig): string {
	return path.join(getServerBundleOutputPaths(appConfig).serverOutdir, PRODUCTION_ASSET_LEDGER_FILENAME);
}

/**
 * Writes the app runtime's asset ledger, with the HTML module-script URLs of the same build, to
 * `<distDir>/server/processed-assets.json`.
 *
 * @remarks
 * The production prebuild writes it right after the app-wide browser build, so the Lit static-render worker can
 * restore it during the export, and the build writes it again once rendering has processed every file dependency.
 */
export function writeProductionAssetLedger(
	appConfig: EcoPagesAppConfig,
	htmlPageModuleScriptUrls: ReadonlyMap<string, string>,
): void {
	const runtime = requireAppRuntime(appConfig);
	const payload: ProductionAssetLedgerFile = {
		version: PRODUCTION_ASSET_LEDGER_VERSION,
		buildId: ensureProductionBuildId(appConfig),
		...runtime.processedAssets.serialize(),
		htmlPageModuleScriptUrls: Object.fromEntries(
			[...htmlPageModuleScriptUrls].sort(([left], [right]) => left.localeCompare(right)),
		),
		declaredKeys: sortRecord(runtime.sourceKeys.declaredKeys(), sortRecord),
		pathKeys: sortRecord(runtime.sourceKeys.pathKeys()),
		linkedPackages: runtime.sourceKeys.linkedPackages(),
	};
	const ledgerPath = getLedgerPath(appConfig);
	fileSystem.ensureDir(path.dirname(ledgerPath));
	fileSystem.write(ledgerPath, `${JSON.stringify(payload, null, '\t')}\n`);
}

/** Removes the file a previous build wrote, so a failed build cannot leave it for `ecopages start`. */
export function clearProductionAssetLedger(appConfig: EcoPagesAppConfig): void {
	fileSystem.remove(getLedgerPath(appConfig));
}

function sortRecord<T>(record: Record<string, T>, sortValue: (value: T) => T = (value) => value): Record<string, T> {
	return Object.fromEntries(
		Object.entries(record)
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([key, value]) => [key, sortValue(value)]),
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isRecordOfStrings(value: unknown): boolean {
	return isRecord(value) && Object.values(value).every((item) => typeof item === 'string');
}

function isRecordOfArrays(value: unknown): boolean {
	return value === undefined || (isRecord(value) && Object.values(value).every((item) => Array.isArray(item)));
}

function hasBrowserBuildFields(value: Record<string, unknown>): boolean {
	return (
		(value.browserOutputs === undefined || isStringArray(value.browserOutputs)) &&
		(value.browserBuildId === undefined || typeof value.browserBuildId === 'string')
	);
}

function isLedgerFile(value: unknown): value is ProductionAssetLedgerFile {
	return (
		isRecord(value) &&
		value.version === PRODUCTION_ASSET_LEDGER_VERSION &&
		typeof value.buildId === 'string' &&
		Array.isArray(value.entries) &&
		value.entries.every((entry) => isRecord(entry) && typeof entry.key === 'string' && isRecord(entry.asset)) &&
		hasBrowserBuildFields(value) &&
		isRecordOfArrays(value.shells) &&
		isRecordOfArrays(value.packagedDependencies) &&
		isRecord(value.htmlPageModuleScriptUrls) &&
		Object.values(value.htmlPageModuleScriptUrls).every((url) => typeof url === 'string') &&
		isRecord(value.declaredKeys) &&
		Object.values(value.declaredKeys).every(isRecordOfStrings) &&
		isRecordOfStrings(value.pathKeys) &&
		isStringArray(value.linkedPackages)
	);
}

function readProductionAssetLedger(appConfig: EcoPagesAppConfig): ProductionAssetLedgerFile | undefined {
	const ledgerPath = getLedgerPath(appConfig);
	if (!fileSystem.exists(ledgerPath)) {
		const legacyManifestPath = path.join(path.dirname(ledgerPath), LEGACY_BROWSER_CLIENT_MANIFEST_FILENAME);
		if (fileSystem.exists(legacyManifestPath)) {
			throw new Error(
				`${path.relative(appConfig.rootDir, legacyManifestPath)} was written by an earlier version of Ecopages. Run \`ecopages build\` again.`,
			);
		}
		return undefined;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(fileSystem.readFileSync(ledgerPath).toString());
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Could not read ${path.relative(appConfig.rootDir, ledgerPath)} (${detail}). Run \`ecopages build\` again.`,
			{ cause: error },
		);
	}
	const version = isRecord(parsed) ? parsed.version : undefined;
	if (version !== PRODUCTION_ASSET_LEDGER_VERSION) {
		throw new Error(
			`${path.relative(appConfig.rootDir, ledgerPath)} was written by another version of Ecopages (format ${typeof version === 'number' ? version : 1}; this version reads format ${PRODUCTION_ASSET_LEDGER_VERSION}). Run \`ecopages build\` again.`,
		);
	}
	try {
		if (!isLedgerFile(parsed)) throw new Error('unsupported ledger shape');
		return parsed;
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Could not read ${path.relative(appConfig.rootDir, ledgerPath)} (${detail}). Run \`ecopages build\` again.`,
			{ cause: error },
		);
	}
}

function assertOutputsExist(appConfig: EcoPagesAppConfig, ledger: ProductionAssetLedgerFile): void {
	const htmlOutputs = Object.values(ledger.htmlPageModuleScriptUrls).map((url) =>
		path.resolve(appConfig.absolutePaths.distDir, url.replace(/^\/+/, '').split(/[?#]/, 1)[0] ?? ''),
	);
	const replayed = [
		...Object.values(ledger.shells ?? {}),
		...Object.values(ledger.packagedDependencies ?? {}),
	].flatMap((assets) => assets.flatMap((asset) => (asset.filepath && !asset.inline ? [asset.filepath] : [])));
	const outputDir = path.resolve(appConfig.rootDir, appConfig.distDir);
	const outputs = [...(ledger.browserOutputs ?? []), ...replayed].map((output) => path.resolve(outputDir, output));
	for (const outputPath of [...outputs, ...htmlOutputs]) {
		if (!isPathStrictlyInside(outputPath, appConfig.absolutePaths.distDir) || !fileSystem.exists(outputPath)) {
			throw new Error(
				`The production asset ledger references missing output ${toRootRelativePath(appConfig.rootDir, outputPath)}. Run \`ecopages build\` again.`,
			);
		}
	}
}

/**
 * Loads the record written by `ecopages build` into the app runtime's ledger, if the build wrote one.
 *
 * @remarks
 * Once restored, asset processing serves every script the app-wide browser build bundled from its emitted
 * output. Returns the HTML module-script URLs, by source key, and the declared and path keys the build recorded.
 */
export function restoreProductionAssetLedger(appConfig: EcoPagesAppConfig):
	| (Pick<ProductionAssetLedgerFile, 'declaredKeys' | 'pathKeys' | 'linkedPackages'> & {
			htmlPageModuleScriptUrls: Map<string, string>;
	  })
	| undefined {
	const ledger = readProductionAssetLedger(appConfig);
	if (!ledger) return undefined;
	assertOutputsExist(appConfig, ledger);
	requireAppRuntime(appConfig).processedAssets.restore(ledger);
	return {
		htmlPageModuleScriptUrls: new Map(Object.entries(ledger.htmlPageModuleScriptUrls)),
		declaredKeys: ledger.declaredKeys,
		pathKeys: ledger.pathKeys,
		linkedPackages: ledger.linkedPackages,
	};
}
