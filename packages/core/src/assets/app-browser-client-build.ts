import { contentHash } from '../utils/content-hash.ts';
import { findPackageRoot, splitPackagePath, toPackagePath } from '../utils/package-path.ts';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { collectBuildEntryInputPaths, collectBuildOutputImports, getBuildEntryOutput } from '../build/build-graph.ts';
import type { BuildSuccess } from '../build/build-adapter.ts';
import { assertBuildSucceeded } from '../build/build-log.ts';
import { RESOLVED_ASSETS_DIR } from '../constants.ts';
import type { GroupedGraphBuildPlan } from '../route-renderer/orchestration/page-browser-graph/grouped-graph-build-plan.ts';
import {
	collectHtmlPageModuleScriptBuildInputs,
	setPrebuiltHtmlPageModuleScriptUrls,
} from '../html-pages/html-page-module-scripts.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { BrowserBundleService, type BrowserBundleGroupedEntry } from './browser-bundle.service.ts';
import { getAssetDependencyKey, getDeclaredDependencyKey } from './asset-processing-service/asset-dependency-keys.ts';
import type {
	AssetDefinition,
	FileScriptAsset,
	NodeModuleScriptAsset,
	ProcessedAsset,
	ScriptAsset,
} from './asset-processing-service/assets.types.ts';
import { isBundleableScript } from './asset-processing-service/bundleable-script.ts';

/** Source bytes from which another installed package gets its own chunk alongside the Ecopages package chunks. */
const PACKAGE_CHUNK_MIN_SIZE = 10 * 1024;

type BundledScript = FileScriptAsset | NodeModuleScriptAsset;

type BuildEntry = {
	entryName: string;
	entrypoint: string;
	/** The first dependency that declared this entry, which supplies its build options; none for an HTML module script. */
	dependency?: BundledScript;
	/** Each dependency that declared this entry, by the dependency key rendering looks its output up with. */
	declarations: Map<string, AssetDefinition>;
};

function hash(value: string): string {
	return contentHash(value, 16);
}

function toPublicUrl(appConfig: EcoPagesAppConfig, filepath: string): string {
	return `/${path.relative(appConfig.absolutePaths.distDir, filepath)}`;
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
		: requireAppRuntime(appConfig).buildAdapter.resolve(importPath, appConfig.rootDir);
}

/** The file a bundled script is built from: the file itself, or the file a package specifier resolves to. */
function resolveBundleEntryPath(
	appConfig: EcoPagesAppConfig,
	dependency: FileScriptAsset | NodeModuleScriptAsset,
): string {
	return dependency.source === 'file'
		? dependency.filepath
		: resolvePackageScriptEntry(appConfig, dependency.importPath);
}

function toRealPath(file: string): string {
	return fileSystem.exists(file) ? fileSystem.realpath(file) : file;
}

/**
 * Fails when two declarations that share a dependency key resolve to different installed copies of a package.
 *
 * @remarks
 * A package script is keyed by `<name>@<version>/<path>`, so the key survives moving the project or another store
 * layout, and two declarations of one version from two folders get one key. Building only the first would serve
 * one copy where the second was declared. The development vendor graph and the browser build refuse the same
 * condition for Ecopages packages, naming both package roots.
 */
function assertOneInstalledCopy(existing: string, declared: string): void {
	const first = toRealPath(existing);
	const second = toRealPath(declared);
	if (first === second) return;
	const packagePath = toPackagePath(first);
	if (!packagePath || packagePath !== toPackagePath(second)) return;
	const { subpath } = splitPackagePath(packagePath);
	const identity = packagePath.slice(0, packagePath.length - subpath.length - 1);
	throw new Error(
		`[ecopages] Two installed copies of "${identity}" were found at "${findPackageRoot(first)}" and "${findPackageRoot(second)}". Align the installed versions so Browser Scripts resolve to one package root.`,
	);
}

/**
 * The entries of one app-wide build, one per declared dependency key.
 *
 * @remarks
 * Each entry keeps the dependencies that declared it under their own dependency key, so the output is recorded
 * where rendering looks each declaration up, whether it was declared before or after the build prepared it.
 */
class BuildEntries {
	private readonly entriesByKey = new Map<string, BuildEntry>();
	private readonly appConfig: EcoPagesAppConfig;

	constructor(appConfig: EcoPagesAppConfig) {
		this.appConfig = appConfig;
	}

	get entries(): BuildEntry[] {
		return [...this.entriesByKey.values()];
	}

	/** Each entry with the declared dependency key it was added under. */
	get keyedEntries(): ReadonlyMap<string, BuildEntry> {
		return this.entriesByKey;
	}

	/** Adds `dependency` to the build when it can be bundled, and records it as one of its entry's declarations. */
	add(dependency: AssetDefinition, integrationName: string): void {
		if (!isBundleableScript(dependency)) return;
		const key = getDeclaredDependencyKey(dependency, this.appConfig.rootDir);
		let entry = this.entriesByKey.get(key);
		if (entry && dependency.source === 'node-module') {
			assertOneInstalledCopy(entry.entrypoint, resolveBundleEntryPath(this.appConfig, dependency));
		}
		if (!entry) {
			const entrypoint = resolveBundleEntryPath(this.appConfig, dependency);
			assertAppBuildOptions(entrypoint, integrationName, dependency.bundleOptions);
			entry = {
				entryName: `client-${hash(key)}`,
				entrypoint,
				dependency,
				declarations: new Map(),
			};
			this.entriesByKey.set(key, entry);
		}
		entry.declarations.set(getAssetDependencyKey(dependency, this.appConfig.rootDir), dependency);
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
	const bundledSourceFilepaths = [
		...new Set([
			...(declaration.bundledSourceFilepaths ?? []),
			...inputPaths.filter((inputPath) => path.resolve(inputPath) !== path.resolve(entrypoint)),
		]),
	];
	return {
		filepath,
		sourceFilepath: declaration.source === 'file' ? declaration.filepath : undefined,
		srcUrl: toPublicUrl(appConfig, filepath),
		kind: 'script',
		position: declaration.position,
		attributes: declaration.attributes,
		inline: false,
		excludeFromHtml: declaration.kind === 'script' ? declaration.excludeFromHtml : undefined,
		...(declaration.kind === 'script' && declaration.preload
			? { preload: true, preloadImports: [...preloadImports] }
			: {}),
		packageRole: declaration.packageRole,
		groupedBundle: declaration.kind === 'script' ? declaration.groupedBundle : undefined,
		...(bundledSourceFilepaths.length > 0 ? { bundledSourceFilepaths } : {}),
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
		const emitted = new Set(result.outputs.map(({ path: emittedPath }) => emittedPath));
		const preloadImports = collectBuildOutputImports(result, output, { staticOnly: true })
			.filter((imported) => emitted.has(imported))
			.map((imported) => toPublicUrl(appConfig, imported));
		for (const declaration of entry.declarations.values()) {
			ledger.record(
				declaration,
				createProcessedAsset(appConfig, declaration, output, entry.entrypoint, inputPaths, preloadImports),
			);
		}
	}
}

function collectHtmlScriptUrls(
	appConfig: EcoPagesAppConfig,
	result: BuildSuccess,
	htmlEntryNames: ReadonlyMap<string, string>,
): Map<string, string> {
	const urls = new Map<string, string>();
	for (const [script, entryName] of htmlEntryNames) {
		const output = getBuildEntryOutput(result, entryName, appConfig.rootDir);
		if (output) {
			urls.set(fileSystem.realpath(script), toPublicUrl(appConfig, output));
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
	const entryOptions = buildEntries.map((entry) => entry.dependency?.bundleOptions);
	const external = [...new Set(entryOptions.flatMap((options) => options?.external ?? []))];
	const plugins = [...new Set(entryOptions.flatMap((options) => options?.plugins ?? []))];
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
	for (const [key, entry] of entries.keyedEntries) {
		let delivered: string[] | undefined;
		for (const plan of plans) {
			const planned = plan.deliveredStylesheetsByScript?.get(key);
			if (!planned) continue;
			delivered = delivered ? delivered.filter((file) => planned.includes(file)) : [...planned];
		}
		if (delivered) byEntry[entry.entrypoint] = delivered;
	}
	return byEntry;
}

/**
 * Builds the production browser client once for the app.
 *
 * @remarks
 * Every script the plans declare and every HTML module script share one module graph. Each entry's output is
 * recorded in `AppRuntime.processedAssets` along with every emitted file and their shared build identity.
 * HTML module-script URLs go to the HTML Page state.
 */
export async function buildAppBrowserClient(
	appConfig: EcoPagesAppConfig,
	plans: readonly GroupedGraphBuildPlan[],
): Promise<void> {
	const entries = new BuildEntries(appConfig);
	for (const plan of plans) addPlanEntries(plan, entries);
	const htmlInputs = collectHtmlPageModuleScriptBuildInputs(appConfig);
	const buildEntries = entries.entries;
	const htmlEntryNames = new Map<string, string>();
	for (const script of htmlInputs.scripts) {
		if (!fileSystem.exists(script)) continue;
		const entryName = `html-${hash(path.resolve(script))}`;
		htmlEntryNames.set(script, entryName);
		buildEntries.push({ entryName, entrypoint: script, declarations: new Map() });
	}

	const build =
		buildEntries.length > 0
			? await executeAppBrowserBuild(
					appConfig,
					buildEntries,
					htmlEntryNames,
					[...new Set(plans.flatMap((plan) => plan.deliveredStylesheets))],
					deliveredStylesheetsByEntry(plans, entries),
				)
			: { htmlScriptUrls: new Map<string, string>(), outputPaths: [] };
	requireAppRuntime(appConfig).processedAssets.recordBrowserOutputs(build.outputPaths);
	setPrebuiltHtmlPageModuleScriptUrls(appConfig, build.htmlScriptUrls);
}
