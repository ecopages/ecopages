import { realpathIfPresent } from '../utils/realpath-if-present.ts';
import { contentHash } from '../utils/content-hash.ts';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { collectBuildEntryInputPaths, collectBuildOutputImports, getBuildEntryOutput } from '../build/build-graph.ts';
import type { BuildSuccess } from '../build/build-adapter.ts';
import { assertBuildSucceeded } from '../build/build-log.ts';
import { RESOLVED_ASSETS_DIR } from '../constants.ts';
import { distPublicUrl } from './dist-public-url.ts';
import type { GroupedGraphBuildPlan } from '../route-renderer/orchestration/page-browser-graph/grouped-graph-build-plan.ts';
import {
	collectHtmlPageModuleScriptBuildInputs,
	setPrebuiltHtmlPageModuleScriptUrls,
} from '../html-pages/html-page-module-scripts.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { toBrowserImportKey } from './browser-imports.ts';
import { requireAppRuntime, requireBuildRuntime } from '../utils/app-runtime.ts';
import { BrowserBundleService, type BrowserBundleGroupedEntry } from './browser-bundle.service.ts';
import { getAssetDependencyKey, getDeclaredDependencyKey } from './asset-processing-service/asset-dependency-keys.ts';
import { fileAssetPath, fileAssetSourceKey } from './asset-processing-service/file-asset-source.ts';
import type {
	AssetDefinition,
	FileScriptAsset,
	NodeModuleScriptAsset,
	ProcessedAsset,
	ScriptAsset,
} from './asset-processing-service/assets.types.ts';
import { isBundleableScript } from './asset-processing-service/bundleable-script.ts';
import { getBundleProfilePlugins } from './bundle-profile-plugins.ts';

/** Source bytes from which another installed package gets its own chunk alongside the Ecopages package chunks. */
const PACKAGE_CHUNK_MIN_SIZE = 10 * 1024;

type BuildEntry = {
	entryName: string;
	entrypoint: string;
	/** The build options of the dependencies that declared this entry, by declared dependency key. */
	bundleOptions: Map<string, ScriptAsset['bundleOptions']>;
	/** Each dependency that declared this entry, by the dependency key rendering looks its output up with. */
	declarations: Map<string, AssetDefinition>;
};

function hash(value: string): string {
	return contentHash(value, 16);
}

function toPublicUrl(appConfig: EcoPagesAppConfig, filepath: string): string {
	return distPublicUrl(appConfig.basePath, appConfig.absolutePaths.distDir, filepath);
}

/**
 * The file a package script's specifier resolves to from the app, which is the entry of the build.
 *
 * @remarks
 * A script that names a package is the file itself, as Vite builds a module a page links, so the build adds no
 * module of its own that imports it.
 */
function resolvePackageScriptEntry(appConfig: EcoPagesAppConfig, importPath: string): string {
	return path.isAbsolute(importPath)
		? importPath
		: requireBuildRuntime(appConfig).buildAdapter.resolve(importPath, appConfig.rootDir);
}

/** The file a bundled script is built from: the file itself, or the file a package specifier resolves to. */
function resolveBundleEntryPath(
	appConfig: EcoPagesAppConfig,
	dependency: FileScriptAsset | NodeModuleScriptAsset,
): string {
	return dependency.source === 'file'
		? fileAssetPath(requireAppRuntime(appConfig).sourceKeys, dependency)
		: resolvePackageScriptEntry(appConfig, dependency.importPath);
}

/**
 * The entries of one app-wide build, one per file.
 *
 * @remarks
 * Declarations of one file can differ in their key: the profile of a React island names the islands of its Page. The
 * build shares one module graph, so a second entry for the file would only add a file that re-exports the first, which
 * no Page names.
 *
 * Each entry keeps the dependencies that declared it under their own dependency key, so the output is recorded
 * where rendering looks each declaration up, whether it was declared before or after the build prepared it.
 */
class BuildEntries {
	private readonly entriesByFile = new Map<string, BuildEntry>();
	private readonly appConfig: EcoPagesAppConfig;

	constructor(appConfig: EcoPagesAppConfig) {
		this.appConfig = appConfig;
	}

	get entries(): BuildEntry[] {
		return [...this.entriesByFile.values()];
	}

	/** The entry for a module script an HTML Page links: the declared one when a dependency declared the same file. */
	addHtmlScript(script: string): BuildEntry {
		const file = requireAppRuntime(this.appConfig).sourceKeys.key(script);
		let entry = this.entriesByFile.get(file);
		if (!entry) {
			entry = {
				entryName: `html-${hash(file)}`,
				entrypoint: script,
				bundleOptions: new Map(),
				declarations: new Map(),
			};
			this.entriesByFile.set(file, entry);
		}
		return entry;
	}

	/**
	 * Adds `dependency` to the build when it can be bundled, and records it as one of its entry's declarations.
	 *
	 * @throws When the dependency resolves to a second installed copy of a package, which one key would otherwise
	 * hide. The entry file is keyed before the dependency, whatever form declared it, so the key and the check are
	 * the ones every other keying uses.
	 */
	add(dependency: AssetDefinition, integrationName: string): void {
		if (!isBundleableScript(dependency)) return;
		const keys = requireAppRuntime(this.appConfig).sourceKeys;
		const entrypoint = resolveBundleEntryPath(this.appConfig, dependency);
		const file = keys.key(entrypoint);
		const key = getDeclaredDependencyKey(dependency, keys);
		let entry = this.entriesByFile.get(file);
		if (!entry) {
			entry = {
				entryName: `client-${hash(file)}`,
				entrypoint,
				bundleOptions: new Map(),
				declarations: new Map(),
			};
			this.entriesByFile.set(file, entry);
		}
		if (!entry.bundleOptions.has(key)) {
			assertAppBuildOptions(entrypoint, integrationName, dependency.bundleOptions);
			entry.bundleOptions.set(key, dependency.bundleOptions);
		}
		entry.declarations.set(getAssetDependencyKey(dependency, keys), dependency);
	}
}

/** The emitted form of one declaration, as asset processing would return it for that declaration. */
function createProcessedAsset(
	appConfig: EcoPagesAppConfig,
	declaration: AssetDefinition,
	filepath: string,
	entrypoint: string,
	inputPaths: string[],
	preloadImports: readonly string[],
): ProcessedAsset {
	const keys = requireAppRuntime(appConfig).sourceKeys;
	const bundledSourceKeys = [
		...new Set(
			[
				...(declaration.bundledSourceFilepaths ?? []),
				...inputPaths.filter((inputPath) => path.resolve(inputPath) !== path.resolve(entrypoint)),
			].flatMap((sourcePath) => keys.find(sourcePath) ?? []),
		),
	];
	return {
		filepath,
		sourceKey: declaration.source === 'file' ? fileAssetSourceKey(keys, declaration) : undefined,
		srcUrl: toPublicUrl(appConfig, filepath),
		kind: 'script',
		position: declaration.position,
		attributes: declaration.attributes,
		inline: false,
		excludeFromHtml: declaration.kind === 'script' ? declaration.excludeFromHtml : undefined,
		requiredElementAttribute: declaration.kind === 'script' ? declaration.requiredElementAttribute : undefined,
		requiredElementNamesUrl: declaration.kind === 'script' ? declaration.requiredElementNamesUrl : undefined,
		...(declaration.kind === 'script' && declaration.preload
			? { preload: true, preloadImports: [...preloadImports] }
			: {}),
		packageRole: declaration.packageRole,
		groupedBundle: declaration.kind === 'script' ? declaration.groupedBundle : undefined,
		...(bundledSourceKeys.length > 0 ? { bundledSourceKeys } : {}),
	};
}

function assertAppBuildOptions(
	entrypoint: string,
	integrationName: string,
	options: NonNullable<ScriptAsset['bundleOptions']> = {},
): void {
	const overrides = [
		options.minify === false && 'minify',
		options.treeshaking === false && 'treeshaking',
		Object.keys(options.define ?? {}).length > 0 && 'define',
		(options.excludeAppBuildPlugins?.length ?? 0) > 0 && 'excludeAppBuildPlugins',
	].filter(Boolean);

	if (overrides.length > 0) {
		throw new Error(
			`[ecopages] Browser Script "${entrypoint}" declared by Integration "${integrationName}" overrides ${overrides.join(', ')} in bundleOptions. Remove the override to use the app-wide browser build.`,
		);
	}
}

/**
 * Adds one plan's scripts to the build.
 *
 * @remarks
 * Planning prepared each script as asset processing prepares it, so it is recorded under the key rendering looks
 * it up with. Island and lazy entries are recorded under the key they were declared with.
 */
function addPlanEntries(plan: GroupedGraphBuildPlan, entries: BuildEntries): void {
	for (const script of plan.bundledScripts) {
		entries.add(script, plan.integrationName);
	}
	for (const { dependency, integrationName } of plan.pageClientEntries) {
		entries.add(dependency, integrationName);
	}
}

/** Records each entry's output under the key of every dependency that declared it. */
function recordBuiltEntries(appConfig: EcoPagesAppConfig, result: BuildSuccess, entries: BuildEntry[]): void {
	const ledger = requireAppRuntime(appConfig).processedAssets;
	for (const entry of entries) {
		const output = getBuildEntryOutput(result, entry.entryName, appConfig.rootDir);
		if (!output) throw new Error(`No build output generated for app browser client entry ${entry.entryName}`);
		const inputPaths = collectBuildEntryInputPaths(result, entry.entrypoint, appConfig.rootDir);
		const preloadImports = collectStaticImportUrls(appConfig, result, output);
		for (const declaration of entry.declarations.values()) {
			ledger.record(
				declaration,
				createProcessedAsset(appConfig, declaration, output, entry.entrypoint, inputPaths, preloadImports),
			);
		}
	}
}

/** The public URLs of the files `output` imports statically. */
function collectStaticImportUrls(appConfig: EcoPagesAppConfig, result: BuildSuccess, output: string): string[] {
	const emitted = new Set(result.outputs.map(({ path: emittedPath }) => emittedPath));
	return collectBuildOutputImports(result, output, { staticOnly: true })
		.filter((imported) => emitted.has(imported))
		.map((imported) => toPublicUrl(appConfig, imported));
}

function recordBrowserImports(appConfig: EcoPagesAppConfig, result: BuildSuccess): void {
	const ledger = requireAppRuntime(appConfig).processedAssets;
	for (const { importer, specifier, output } of result.exposedImports ?? []) {
		ledger.recordBrowserImport(toBrowserImportKey(appConfig, importer, specifier), {
			url: toPublicUrl(appConfig, output),
			imports: collectStaticImportUrls(appConfig, result, output),
		});
	}
}

/**
 * The Site Path of each HTML Page module script's output, by source key.
 *
 * @remarks
 * Site Paths, not public URLs: the asset ledger records them and a start resolves each one to its file under
 * `dist/client`, which is laid out from the site root. The HTML Page renderer adds the Base Path as it emits one.
 */
function collectHtmlScriptUrls(
	appConfig: EcoPagesAppConfig,
	result: BuildSuccess,
	htmlEntryNames: ReadonlyMap<string, string>,
): Map<string, string> {
	const { sourceKeys } = requireAppRuntime(appConfig);
	const urls = new Map<string, string>();
	for (const [script, entryName] of htmlEntryNames) {
		const output = getBuildEntryOutput(result, entryName, appConfig.rootDir);
		if (output) {
			urls.set(sourceKeys.key(script), distPublicUrl('', appConfig.absolutePaths.distDir, output));
		}
	}
	return urls;
}

async function executeAppBrowserBuild(
	appConfig: EcoPagesAppConfig,
	buildEntries: BuildEntry[],
	htmlEntryNames: ReadonlyMap<string, string>,
	deliveredStylesheets: readonly string[],
	deliveredStylesheetsByEntry: Readonly<Record<string, readonly string[]>>,
): Promise<{ htmlScriptUrls: Map<string, string>; outputPaths: string[] }> {
	const entriesForBuild: BrowserBundleGroupedEntry[] = buildEntries.map(({ entryName, entrypoint }) => ({
		entryName,
		entrypoint,
	}));
	const entryOptions = buildEntries.flatMap((entry) => [...entry.bundleOptions.values()]);
	const external = [...new Set(entryOptions.flatMap((options) => options?.external ?? []))];
	const plugins = getBundleProfilePlugins(
		appConfig,
		entryOptions.map((options) => options?.profile),
	);
	const browserBundleService = new BrowserBundleService(appConfig);
	const result = await browserBundleService.bundleGroupedEntries(entriesForBuild, {
		lane: 'build',
		outdir: path.join(appConfig.absolutePaths.distDir, RESOLVED_ASSETS_DIR),
		root: appConfig.rootDir,
		external: external.length > 0 ? external : undefined,
		plugins: plugins.length > 0 ? plugins : undefined,
		splitting: true,
		naming: '[name]-[hash].[ext]',
		minify: true,
		treeshaking: true,
		packageChunks: { minSize: PACKAGE_CHUNK_MIN_SIZE },
		deliveredStylesheets,
		deliveredStylesheetsByEntry,
		exposedImports: true,
	});
	assertBuildSucceeded(result, '[ecopages] Could not build the app browser client');
	const outputPaths = result.outputs.map(({ path: output }) => output);
	for (const output of outputPaths) {
		if (output.endsWith('.js') || output.endsWith('.css')) fileSystem.gzipFile(output);
	}
	recordBuiltEntries(
		appConfig,
		result,
		buildEntries.filter((entry) => entry.declarations.size > 0),
	);

	recordBrowserImports(appConfig, result);

	return { htmlScriptUrls: collectHtmlScriptUrls(appConfig, result, htmlEntryNames), outputPaths };
}

/**
 * The stylesheets every Page that loads a script entry delivers, by the entry's file: what all the plans that bundle
 * it share.
 */
function deliveredStylesheetsByEntry(
	plans: readonly GroupedGraphBuildPlan[],
	entries: BuildEntries,
): Record<string, readonly string[]> {
	const byEntry: Record<string, readonly string[]> = {};
	for (const entry of entries.entries) {
		let delivered: string[] | undefined;
		for (const plan of plans) {
			for (const key of entry.bundleOptions.keys()) {
				const planned = plan.deliveredStylesheetsByScript?.get(key);
				if (!planned) continue;
				delivered = delivered ? delivered.filter((file) => planned.includes(file)) : [...planned];
			}
		}
		if (delivered) byEntry[entry.entrypoint] = delivered;
	}
	return byEntry;
}

/**
 * Throws for the first stylesheet the server graph imports that no planned Page delivers.
 *
 * @remarks
 * The server graph is built before the Pages it holds are planned, so its build leaves what discovery did not find for
 * this check ({@link AppRuntime.undeliverableStylesheets}).
 */
function assertServerStylesheetsDelivered(appConfig: EcoPagesAppConfig, delivered: readonly string[]): void {
	const deliveredFiles = new Set(delivered.map(realpathIfPresent));
	for (const { error, stylesheet } of requireAppRuntime(appConfig).undeliverableStylesheets.values()) {
		if (stylesheet.stylesheet !== undefined && deliveredFiles.has(stylesheet.stylesheet)) continue;
		if (!stylesheet.reachesPage()) throw error;
	}
}

/**
 * Builds the production browser client once for the app.
 *
 * @remarks
 * Every script the plans declare and every HTML module script share one module graph. Each entry's output is
 * recorded in `AppRuntime.processedAssets` along with every emitted file and their shared build identity.
 * HTML module-script URLs go to the HTML Page state.
 *
 * @param htmlFiles - The HTML files the build's server modules hold; the shell and the Pages are added to them.
 */
export async function buildAppBrowserClient(
	appConfig: EcoPagesAppConfig,
	plans: readonly GroupedGraphBuildPlan[],
	htmlFiles: readonly string[],
): Promise<void> {
	const entries = new BuildEntries(appConfig);
	for (const plan of plans) addPlanEntries(plan, entries);
	const htmlInputs = collectHtmlPageModuleScriptBuildInputs(appConfig, htmlFiles);
	const htmlEntryNames = new Map<string, string>();
	for (const script of htmlInputs.scripts) {
		if (fileSystem.exists(script)) htmlEntryNames.set(script, entries.addHtmlScript(script).entryName);
	}
	const buildEntries = entries.entries;
	const deliveredStylesheets = [...new Set(plans.flatMap((plan) => plan.deliveredStylesheets))];
	assertServerStylesheetsDelivered(appConfig, deliveredStylesheets);

	const build =
		buildEntries.length > 0
			? await executeAppBrowserBuild(
					appConfig,
					buildEntries,
					htmlEntryNames,
					deliveredStylesheets,
					deliveredStylesheetsByEntry(plans, entries),
				)
			: { htmlScriptUrls: new Map<string, string>(), outputPaths: [] };
	requireAppRuntime(appConfig).processedAssets.recordBrowserOutputs(build.outputPaths);
	for (const integration of appConfig.integrations) await integration.browserBuilt(build.outputPaths);
	setPrebuiltHtmlPageModuleScriptUrls(appConfig, htmlInputs, build.htmlScriptUrls);
}
