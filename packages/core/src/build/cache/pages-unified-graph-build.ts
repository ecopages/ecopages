/**
 * Unified production server-module graph.
 *
 * `ecopages build` emits every server entry into `dist/server/` and writes
 * `server-modules.json`. `ecopages start` imports those modules and never compiles.
 */

import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { isEcopagesEnvDisabled } from '../../env.ts';
import { isProductionRuntime } from '../../utils/runtime.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import {
	requireBrowserBuildGlobalScriptResolution,
	setupAppRuntimeIntegrations,
} from '../app-build-manifest-runtime.ts';
import { appLogger } from '../../global/app-logger.ts';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';
import { requireBuildQueue } from '../runtime/build-queue.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import { scanRolldownBuild } from '../rolldown/rolldown-build-adapter.ts';
import { realpathOfDirectory } from '../preserve-import-meta-transform.ts';
import { createServerBuildRequest, type ServerBuildRequestInput } from '../runtime/build-request-policy.ts';
import type { BuildSuccess } from '../contracts/build-contracts.ts';
import { getBuildEntryOutput } from '../build-graph.ts';
import { fromRolldownModuleId } from '../rolldown/rolldown-module-id.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { ErrorPageLoaders, StaticRoute } from '../../types/contracts.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import {
	type ProductionServerModulesManifest,
	loadProductionServerModules,
	writeProductionServerModulesManifest,
} from '../server/server-modules-manifest.ts';
import { getServerBundleOutputPaths } from '../server-bundle-deploy-manifest.ts';
import { ensureProductionBuildId } from '../production-build-id.ts';
import {
	collectServerModuleEntries,
	isRolldownServerModuleEntry,
	type ServerModuleEntryRouteSource,
} from './server-module-entries.ts';

/**
 * True when a production build should emit the server-modules map.
 *
 * @remarks
 * Enabled by default in production builds. `ECOPAGES_UNIFIED_PAGES_GRAPH=false` or `0` opts out, which the
 * bench parity suite uses as its per-page build oracle. Production `ecopages start` still requires
 * the emitted server-modules map from a build that did emit.
 */
export function shouldBuildPagesUnifiedGraph(): boolean {
	return !isEcopagesEnvDisabled('ECOPAGES_UNIFIED_PAGES_GRAPH') && isProductionRuntime();
}

/**
 * @remarks
 * Pages of an Integration that compiles its own modules (`compilePageModule`), such as
 * HTML Pages, are not bundled, so they stay out of the Rolldown graph.
 */
export function isPagesUnifiedGraphPage(filePath: string, appConfig: EcoPagesAppConfig): boolean {
	const owner = findIntegrationForFile(appConfig.integrations, path.normalize(filePath));
	return owner !== undefined && !owner.compilePageModule;
}

/**
 * Readable output stem unique for every source path.
 *
 * @remarks
 * Sanitizing `src/pages/foo-bar` and `src/pages/foo/bar` would otherwise yield
 * the same stem and overwrite one emitted module with the other.
 */
function createSafeGraphEntryKey(entryPath: string, rootDir: string): string {
	const sourceKey = toRootRelativePath(rootDir, entryPath);
	const relativePath = sourceKey.replace(/\.[^.]+$/u, '');
	const readable = relativePath.replace(/[^a-zA-Z0-9]+/gu, '-').replace(/^-+|-+$/gu, '');
	return `${readable.length > 0 ? readable : 'page'}-${contentHash(sourceKey, 8)}`;
}

function uniqueEntryPaths(entryPaths: readonly string[]): string[] {
	return [...new Set(entryPaths.map((entryPath) => path.resolve(entryPath)))];
}

async function emitCompiledPageModule(
	appConfig: EcoPagesAppConfig,
	filePath: string,
	outdir: string,
): Promise<{ sourceKey: string; relativePath: string; outputPath: string }> {
	const owner = findIntegrationForFile(appConfig.integrations, path.normalize(filePath));
	if (!owner?.compilePageModule) {
		throw new Error(`No compilePageModule implementation for ${filePath}`);
	}
	if (!owner.serializeCompiledPageModule) {
		throw new Error(`No serializeCompiledPageModule implementation for ${filePath}`);
	}

	const compiled = await owner.compilePageModule(filePath, appConfig);
	const { contents } = owner.serializeCompiledPageModule(compiled, { rootDir: appConfig.rootDir, filePath });

	const sourceKey = toRootRelativePath(appConfig.rootDir, filePath);
	const relativePath = `${createSafeGraphEntryKey(filePath, appConfig.rootDir)}-html.json`;
	const outputPath = path.join(outdir, relativePath);
	fileSystem.ensureDir(outdir);
	fileSystem.write(outputPath, contents);
	return { sourceKey, relativePath, outputPath };
}

function reviveCompiledPageModuleFromDisk(appConfig: EcoPagesAppConfig, filePath: string, outputPath: string): unknown {
	const owner = findIntegrationForFile(appConfig.integrations, path.normalize(filePath));
	if (!owner?.reviveCompiledPageModule) {
		throw new Error(`No reviveCompiledPageModule implementation for ${filePath}`);
	}
	return owner.reviveCompiledPageModule(fileSystem.readFileSync(outputPath).toString(), {
		rootDir: appConfig.rootDir,
		filePath,
	});
}

export async function importEmittedServerModule<T>(
	appConfig: EcoPagesAppConfig,
	filePath: string,
	outputPath: string,
): Promise<T> {
	const owner = findIntegrationForFile(appConfig.integrations, path.normalize(filePath));
	if (owner?.reviveCompiledPageModule) {
		return reviveCompiledPageModuleFromDisk(appConfig, filePath, outputPath) as T;
	}
	return (await import(/* @vite-ignore */ path.toFileUrl(outputPath).href)) as T;
}

/** The server entry and config of a server graph build; see {@link emitProductionServerModules}. */
export type ServerGraphEntry = {
	entryPath: string;
	configPath?: string;
	/**
	 * The files of the config graph already emitted into the output and loaded ({@link emitServerConfigGraph}), by the
	 * real path of each source module. The build fails unless it emits each of them under the same name, since the
	 * running process holds those instances.
	 */
	configGraph?: ReadonlyMap<string, string>;
};

/** Maps the real path of each module the build emitted as its own chunk to its file, relative to `outdir`. */
function emittedChunksBySource(buildResult: BuildSuccess, outdir: string): Map<string, string> {
	const realpathOf = (file: string) => (fileSystem.exists(file) ? fileSystem.realpath(file) : path.resolve(file));
	const chunks = new Map<string, string>();
	for (const [outputPath, chunk] of Object.entries(buildResult.outputGraph)) {
		if (!chunk.isEntry || !chunk.facadeModuleId || chunk.facadeModuleId.startsWith('\0')) continue;
		chunks.set(realpathOf(fromRolldownModuleId(chunk.facadeModuleId)), toRootRelativePath(outdir, outputPath));
	}
	return chunks;
}

/**
 * Fails when the server graph emitted a module of the config graph under another file than the loaded one.
 *
 * @remarks
 * Both builds run the same plugins over the same sources, so this holds unless a plugin's output depends on the rest
 * of the graph. The process would then hold two instances of the module, so the build stops instead.
 */
function assertConfigGraphReused(configGraph: ReadonlyMap<string, string>, emitted: ReadonlyMap<string, string>): void {
	for (const [source, file] of configGraph) {
		const rebuilt = emitted.get(source);
		if (rebuilt === file) continue;
		throw new Error(
			`ecopages: the server graph emitted ${source} as ${rebuilt ?? 'nothing'}, but the config was loaded with ${file}. The config and the files it imports must build the same way alone and in the graph.`,
		);
	}
}

function resolveNamedServerGraphEntries(serverEntry: ServerGraphEntry | undefined): Record<string, string> {
	const namedEntries: Record<string, string> = {};
	if (!serverEntry) return namedEntries;
	namedEntries.app = path.resolve(serverEntry.entryPath);
	if (serverEntry.configPath && fileSystem.exists(serverEntry.configPath)) {
		namedEntries['eco.config'] = path.resolve(serverEntry.configPath);
	}
	return namedEntries;
}

/** The build options that make the unified graph the server graph, and the entries its plugins report. */
function serverGraphIntegrations(appConfig: EcoPagesAppConfig) {
	return appConfig.integrations.map((integration) => ({
		name: integration.name,
		extensions: integration.extensions,
		compilesPageModules: Boolean(integration.compilePageModule),
	}));
}

/**
 * The modules of the server entry's import graph, which import views as View References.
 *
 * @remarks
 * A scan of the entry alone with the same resolution as the graph build, stopping at every view. It runs before the
 * build, so whether an import is a reference never depends on the order the build reaches a module that the entry's
 * graph and a route share.
 */
async function scanServerEntryGraph(
	appConfig: EcoPagesAppConfig,
	serverEntry: ServerGraphEntry,
	outdir: string,
): Promise<Set<string>> {
	const entryGraph = new Set<string>();
	appLogger.debugTime('serverEntryGraphScan');
	await scanRolldownBuild(
		createServerBuildRequest(appConfig, {
			entrypoints: { app: path.resolve(serverEntry.entryPath) },
			outdir,
			serverGraph: {
				entryPath: path.resolve(serverEntry.entryPath),
				appRoot: appConfig.rootDir,
				integrations: serverGraphIntegrations(appConfig),
				scanEntryGraph: (file) => entryGraph.add(file),
			},
		}),
	).finally(() => appLogger.debugTimeEnd('serverEntryGraphScan'));
	return entryGraph;
}

function createServerGraphBuildInput(
	appConfig: EcoPagesAppConfig,
	serverEntry: ServerGraphEntry,
	configEntry: string | undefined,
	outdir: string,
	entryGraph: ReadonlySet<string>,
	scope: {
		routeEntries: () => readonly string[];
		sharedModules?: ReadonlyMap<string, string>;
		onSharedModules: (modules: ReadonlyMap<string, string>) => void;
	},
	reported: { views: Set<string>; ssrScripts: Set<string> },
): Omit<ServerBuildRequestInput, 'entrypoints'> {
	return {
		sourcemap: 'linked',
		configModule: configEntry,
		reportPackagesOutsideRoot: true,
		serverGraph: {
			entryPath: path.resolve(serverEntry.entryPath),
			appRoot: appConfig.rootDir,
			integrations: serverGraphIntegrations(appConfig),
			entryGraph,
			...scope,
			sourceConfig: configEntry
				? path.relative(realpathOfDirectory(outdir), fileSystem.realpath(configEntry))
				: undefined,
			onEntryGraphView: (file: string) => reported.views.add(file),
			onSsrScriptEntry: (file: string) => reported.ssrScripts.add(file),
		},
	};
}

async function emitRolldownServerModules(
	appConfig: EcoPagesAppConfig,
	entryPaths: readonly string[],
	outdir: string,
	serverEntry: ServerGraphEntry | undefined,
	views: Set<string>,
): Promise<Record<string, string>> {
	const namedEntries = resolveNamedServerGraphEntries(serverEntry);
	if (entryPaths.length === 0 && Object.keys(namedEntries).length === 0) {
		return {};
	}

	const entryRecord: Record<string, string> = { ...namedEntries };
	for (const entryPath of entryPaths) {
		entryRecord[createSafeGraphEntryKey(entryPath, appConfig.rootDir)] = entryPath;
	}
	const ssrScripts = new Set<string>();
	const entryGraph = serverEntry ? await scanServerEntryGraph(appConfig, serverEntry, outdir) : undefined;
	const entryPath = serverEntry ? path.resolve(serverEntry.entryPath) : undefined;
	const routeEntries = () => [
		...Object.values(entryRecord).filter((file) => path.resolve(file) !== entryPath),
		...ssrScripts,
	];
	let foundShared: ReadonlyMap<string, string> | undefined;
	const buildGraph = (sharedModules?: ReadonlyMap<string, string>) => {
		views.clear();
		ssrScripts.clear();
		return requireBuildQueue(appConfig).build(
			createServerBuildRequest(appConfig, {
				entrypoints: entryRecord,
				outdir,
				splitting: true,
				preserveModules: true,
				preserveModulesRoot: appConfig.rootDir,
				naming: '[name]-[hash].[ext]',
				ssrScriptEntries: true,
				...(serverEntry && entryGraph
					? createServerGraphBuildInput(
							appConfig,
							serverEntry,
							namedEntries['eco.config'],
							outdir,
							entryGraph,
							{ routeEntries, sharedModules, onSharedModules: (modules) => (foundShared = modules) },
							{ views, ssrScripts },
						)
					: {}),
			}),
			'build',
		);
	};

	appLogger.debugTime('pagesUnifiedGraphBuild');
	let buildResult = await buildGraph();
	if (!buildResult.success && foundShared) buildResult = await buildGraph(foundShared);
	appLogger.debugTimeEnd('pagesUnifiedGraphBuild');
	assertBuildSucceeded(buildResult, 'Pages unified graph build failed');
	if (serverEntry?.configGraph)
		assertConfigGraphReused(serverEntry.configGraph, emittedChunksBySource(buildResult, outdir));

	return collectEmittedServerModules(
		appConfig,
		buildResult,
		outdir,
		[...entryPaths, ...Object.values(namedEntries)],
		{
			reportedEntries: serverEntry ? [...views, ...ssrScripts] : undefined,
		},
	);
}

/**
 * Maps each entry's source to its output file.
 *
 * @remarks
 * Besides the requested entries, the map takes the entries plugins emitted. In the server graph every module is an
 * entry chunk, so only those the plugins reported (`reportedEntries`) are taken.
 */
function collectEmittedServerModules(
	appConfig: EcoPagesAppConfig,
	buildResult: BuildSuccess,
	outdir: string,
	emittedEntries: readonly string[],
	options: { reportedEntries?: readonly string[] },
): Record<string, string> {
	const modules: Record<string, string> = {};
	for (const entryPath of emittedEntries) {
		const compiledOutput = getBuildEntryOutput(buildResult, entryPath, appConfig.rootDir);
		if (!compiledOutput) {
			throw new Error(`Pages unified graph build produced no output for ${entryPath}`);
		}
		modules[toRootRelativePath(appConfig.rootDir, entryPath)] = toRootRelativePath(outdir, compiledOutput);
	}
	const realpathOf = (file: string) => (fileSystem.exists(file) ? fileSystem.realpath(file) : path.resolve(file));
	const reported = options.reportedEntries ? new Set(options.reportedEntries.map(realpathOf)) : undefined;
	for (const [outputPath, chunk] of Object.entries(buildResult.outputGraph)) {
		if (!chunk.isEntry || !chunk.facadeModuleId) continue;
		if (reported && !reported.has(path.resolve(fromRolldownModuleId(chunk.facadeModuleId)))) continue;
		modules[toRootRelativePath(appConfig.rootDir, chunk.facadeModuleId)] ??= toRootRelativePath(outdir, outputPath);
	}
	return modules;
}

/**
 * Emits the config module and the files it imports into `outdir`, as the server graph emits them, and returns the
 * file of each by the real path of its source.
 *
 * @remarks
 * `ecopages build` loads the config from here before it can build the rest of the graph, which needs the config.
 * The server graph build then emits the same files again under the same names (`ServerGraphEntry.configGraph`), so
 * the process keeps one instance of each. `appConfig` only supplies the build's plugins: the config the CLI loaded
 * first, from a build that kept every module's source `import.meta`.
 */
export async function emitServerConfigGraph(
	appConfig: EcoPagesAppConfig,
	serverEntry: { entryPath: string; configPath: string },
	outdir: string,
): Promise<ReadonlyMap<string, string>> {
	const buildResult = await requireBuildQueue(appConfig).build(
		createServerBuildRequest(appConfig, {
			entrypoints: { 'eco.config': path.resolve(serverEntry.configPath) },
			outdir,
			splitting: true,
			preserveModules: true,
			preserveModulesRoot: appConfig.rootDir,
			naming: '[name]-[hash].[ext]',
			ssrScriptEntries: true,
			...createServerGraphBuildInput(
				appConfig,
				serverEntry,
				path.resolve(serverEntry.configPath),
				outdir,
				new Set(),
				{ routeEntries: () => [], onSharedModules: () => undefined },
				{ views: new Set(), ssrScripts: new Set() },
			),
			reportPackagesOutsideRoot: false,
		}),
		'build',
	);
	assertBuildSucceeded(buildResult, 'Server config graph build failed');
	return emittedChunksBySource(buildResult, outdir);
}

function assignProductionServerModules(appConfig: EcoPagesAppConfig, manifest: ProductionServerModulesManifest): void {
	const runtime = requireAppRuntime(appConfig);
	runtime.productionServerModules = manifest;
}

/**
 * Emits every production server entry into `outdir` and writes `server-modules.json`.
 *
 * @remarks
 * The `ssr: true` scripts that declarations list are entries of the same build (see
 * `createSsrScriptEntriesPlugin`), so every module is bundled once and none is evaluated from two copies.
 */
export async function emitProductionServerModules(options: {
	appConfig: EcoPagesAppConfig;
	router: ServerModuleEntryRouteSource;
	staticRoutes?: readonly StaticRoute[];
	errorPageLoaders?: ErrorPageLoaders;
	outdir?: string;
	/**
	 * The server entry and config module. With it the build is the server graph `ecopages start` runs: both are
	 * entries with fixed names (`app.mjs`, `eco.config.mjs`), and the entry's views become View References.
	 */
	serverEntry?: ServerGraphEntry;
}): Promise<ProductionServerModulesManifest> {
	const appConfig = options.appConfig;
	requireBrowserBuildGlobalScriptResolution(appConfig);
	await setupAppRuntimeIntegrations({ appConfig });
	const outdir = path.resolve(options.outdir ?? getServerBundleOutputPaths(appConfig).serverOutdir);
	fileSystem.ensureDir(outdir);

	const collected = collectServerModuleEntries({
		appConfig,
		router: options.router,
		staticRoutes: options.staticRoutes,
		errorPageLoaders: options.errorPageLoaders,
	});

	const rolldownEntries = collected.filter((entryPath) => isRolldownServerModuleEntry(entryPath, appConfig));
	const htmlEntries = collected.filter((entryPath) => !isRolldownServerModuleEntry(entryPath, appConfig));

	const views = new Set<string>();
	const modules = await emitRolldownServerModules(
		appConfig,
		uniqueEntryPaths(rolldownEntries),
		outdir,
		options.serverEntry,
		views,
	);

	for (const view of views) {
		if (!isRolldownServerModuleEntry(view, appConfig)) htmlEntries.push(view);
	}
	for (const htmlEntry of uniqueEntryPaths(htmlEntries)) {
		const emitted = await emitCompiledPageModule(appConfig, htmlEntry, outdir);
		modules[emitted.sourceKey] = emitted.relativePath;
	}

	const manifest: ProductionServerModulesManifest = {
		outdir,
		buildId: ensureProductionBuildId(appConfig),
		modules,
		views: [...views].map((view) => toRootRelativePath(appConfig.rootDir, view)).sort(),
	};
	assignProductionServerModules(appConfig, manifest);
	writeProductionServerModulesManifest(manifest);

	appLogger.debug(`Emitted ${Object.keys(modules).length} production server modules`);
	return manifest;
}

/**
 * Imports the emitted module for `filePath` from the production server-modules map.
 *
 * @remarks
 * Resolves `undefined` when no map was emitted or it does not list the file.
 */
export async function importPagesUnifiedGraphModule<T>(
	appConfig: EcoPagesAppConfig,
	filePath: string,
): Promise<T | undefined> {
	const manifest = loadProductionServerModules(appConfig);
	if (!manifest) {
		return undefined;
	}

	const sourceKey = toRootRelativePath(appConfig.rootDir, filePath);
	const relativePath = manifest.modules[sourceKey];
	if (!relativePath) {
		return undefined;
	}
	const outputPath = path.join(manifest.outdir, relativePath);
	if (!fileSystem.exists(outputPath)) {
		return undefined;
	}

	return importEmittedServerModule<T>(appConfig, filePath, outputPath);
}
