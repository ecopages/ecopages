/**
 * Unified production server-module graph.
 *
 * `ecopages build` emits every server entry into `dist/server/` and writes
 * `server-modules.json`. `ecopages start` imports those modules and never compiles.
 */

import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { isProductionRuntime } from '../../utils/runtime.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import {
	requireBrowserBuildGlobalScriptResolution,
	setupAppRuntimeIntegrations,
} from '../app-build-manifest-runtime.ts';
import { appLogger } from '../../global/app-logger.ts';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';
import { isScriptModule } from '../../plugins/eco-factory-calls.ts';
import { getPartialComponentExports } from '../server/view-module.ts';
import { isExemptFromViewReference } from '../server/view-reference.ts';
import { requireBuildQueue } from '../runtime/build-queue.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import type { ModuleFilesOptions } from '../rolldown/module-files-plugin.ts';
import { scanRolldownBuild } from '../rolldown/rolldown-build-adapter.ts';
import { realpathOfDirectory } from '../preserve-import-meta-transform.ts';
import { listDeclaredServerFiles } from '../copy-server-files.ts';
import { createServerBuildRequest } from '../runtime/build-request-policy.ts';
import type { BuildSuccess } from '../contracts/build-contracts.ts';
import { getBuildEntryOutput } from '../build-graph.ts';
import { moduleSourceFile } from '../rolldown/ssr-script-entries-plugin.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { SERVE_CONFIG_MODULE_ID, type ServerGraphPackageImport } from '../rolldown/server-graph-plugins.ts';
import { createServeConfigData, createServeConfigSource } from '../serve-config-projection.ts';
import type { ErrorPageLoaders, StaticRoute } from '../../types/contracts.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { matchRoleSuffix } from '../../utils/file-roles.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { toSourceKey, type SourceKeys } from '../../utils/source-key.ts';
import {
	collectEmittedTemplates,
	type ProductionServerModulesManifest,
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
 * True when a build should emit the server-modules map: every production build does, since `ecopages start`
 * requires it.
 */
export function shouldBuildPagesUnifiedGraph(): boolean {
	return isProductionRuntime();
}

/**
 * Readable output stem unique for every source path.
 *
 * @remarks
 * Sanitizing `src/pages/foo-bar` and `src/pages/foo/bar` would otherwise yield
 * the same stem and overwrite one emitted module with the other.
 */
export function createSafeGraphEntryKey(entryPath: string, rootDir: string): string {
	const sourceKey = toSourceKey(rootDir, entryPath);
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
		throw new Error(
			`The Integration "${owner.name}" compiles ${filePath} with compilePageModule() but has no serializeCompiledPageModule(), which a production build needs to record the result.`,
		);
	}

	const compiled = await owner.compilePageModule(filePath, appConfig);
	const { contents } = owner.serializeCompiledPageModule(compiled, { rootDir: appConfig.rootDir, filePath });

	const sourceKey = requireAppRuntime(appConfig).sourceKeys.key(filePath);
	const relativePath = `${createSafeGraphEntryKey(filePath, appConfig.rootDir)}-html.json`;
	const outputPath = path.join(outdir, relativePath);
	fileSystem.ensureDir(outdir);
	fileSystem.write(outputPath, contents);
	return { sourceKey, relativePath, outputPath };
}

/** The server entry and config of a server graph build; see {@link buildServerGraph}. */
export type ServerGraphEntry = {
	entryPath: string;
	/**
	 * The source config the graph records for `createApp({ configFile })` to be checked against. App code of a graph
	 * with `serveConfig` must not reach a build-only package through it.
	 */
	sourceConfig?: string;
	/**
	 * Whether the graph is one `ecopages start` runs: it emits the serve config `eco.serve.mjs`, generated from the app
	 * config, and fails when app code reaches a build-only package through the config or an Ecopages build entry.
	 */
	serveConfig?: boolean;
};

/**
 * Maps the real path of each module the build emitted as its own chunk to its file, relative to `outdir`, and lists the
 * files the build made from CommonJS.
 */
function readEmittedChunks(buildResult: BuildSuccess, outdir: string): EmittedChunks {
	const chunks = new Map<string, string>();
	const commonJsFiles = new Set<string>();
	const commonJsModules = new Set(buildResult.dependencyGraph.commonJsEntrypoints);
	for (const [outputPath, chunk] of Object.entries(buildResult.outputGraph)) {
		if (!chunk.isEntry || !chunk.facadeModuleId) continue;
		const source = moduleSourceFile(chunk.facadeModuleId);
		if (source.startsWith('\0')) continue;
		const file = toRootRelativePath(outdir, outputPath);
		chunks.set(realpathOf(source), file);
		if (commonJsModules.has(path.resolve(source))) commonJsFiles.add(file);
	}
	return { chunks, commonJsFiles };
}

function resolveNamedServerGraphEntries(serverEntry: ServerGraphEntry | undefined): Record<string, string> {
	if (!serverEntry) return {};
	return {
		app: path.resolve(serverEntry.entryPath),
		...(serverEntry.serveConfig ? { 'eco.serve': SERVE_CONFIG_MODULE_ID } : {}),
	};
}

/** The build options that make the unified graph the server graph, and the entries its plugins report. */
function serverGraphIntegrations(appConfig: EcoPagesAppConfig) {
	return appConfig.integrations.map((integration) => ({
		name: integration.name,
		extensions: integration.extensions,
		compilesPageModules: Boolean(integration.compilePageModule),
	}));
}

/** What a scan of the server entry and Endpoint import graphs found; see {@link scanServerEntryGraph}. */
type ServerEntryGraphScan = {
	/** The modules of the graph, which import views as View References. */
	modules: Set<string>;
	/** The views those modules import, by real path. */
	views: Set<string>;
};

async function scanEntryGraphModules(
	appConfig: EcoPagesAppConfig,
	entryPath: string,
	outdir: string,
	entrypoints: Record<string, string>,
	endpointEntries: readonly string[],
): Promise<ServerEntryGraphScan> {
	const scan: ServerEntryGraphScan = { modules: new Set(), views: new Set() };
	appLogger.debugTime('serverEntryGraphScan');
	await scanRolldownBuild(
		createServerBuildRequest(appConfig, {
			entrypoints,
			outdir,
			serverGraph: {
				entryPath: path.resolve(entryPath),
				endpointEntries,
				appRoot: appConfig.rootDir,
				cwd: graphRelativeLocation({ entryPath }, outdir).cwd,
				integrations: serverGraphIntegrations(appConfig),
				scanEntryGraph: (file) => scan.modules.add(file),
				onEntryGraphView: (file) => scan.views.add(path.fromNative(realpathOf(file))),
			},
		}),
	).finally(() => appLogger.debugTimeEnd('serverEntryGraphScan'));
	return scan;
}

/**
 * Scans the import graph of the server entry and Endpoint files.
 *
 * @remarks
 * A scan of the server entry and `pages/**\/*.api.*` Endpoints with the same resolution as the graph build, stopping at
 * every view. It runs before the build, so whether an import is a reference never depends on the order the build
 * reaches a module that the entry's graph and a route share.
 */
async function scanServerEntryGraph(
	appConfig: EcoPagesAppConfig,
	entryPath: string,
	outdir: string,
	endpointEntries: readonly string[] = [],
): Promise<ServerEntryGraphScan> {
	const entrypoints: Record<string, string> = { app: path.resolve(entryPath) };
	for (const endpoint of endpointEntries) {
		entrypoints[createSafeGraphEntryKey(endpoint, appConfig.rootDir)] = path.resolve(endpoint);
	}
	return scanEntryGraphModules(appConfig, entryPath, outdir, entrypoints, endpointEntries);
}

/**
 * The views the server entry's import graph imports, by real path: the files the server graph build turns into View
 * References.
 *
 * @remarks
 * The scan the graph build runs first, so a runtime that loads the entry from source, the Bun preload, intercepts
 * exactly the views the build would. It emits nothing.
 */
export async function scanServerEntryViews(appConfig: EcoPagesAppConfig, entryPath: string): Promise<Set<string>> {
	const { views } = await scanServerEntryGraph(appConfig, entryPath, appConfig.absolutePaths.distDir);
	return views;
}

/**
 * Records each package import the graph leaves for the runtime on the app runtime, once per importing folder. An
 * import from a module with no file, such as a View Reference, resolves from the app root.
 */
function recordPackageImport(appConfig: EcoPagesAppConfig): (packageImport: ServerGraphPackageImport) => void {
	const imports = requireAppRuntime(appConfig).serverGraphPackageImports;
	return (packageImport) => {
		const importer =
			packageImport.importer !== undefined && path.isAbsolute(packageImport.importer)
				? packageImport.importer
				: undefined;
		const from = importer === undefined ? '' : path.dirname(importer);
		imports.set(`${packageImport.specifier}\0${packageImport.emittedAs}\0${from}`, { ...packageImport, importer });
	};
}

/**
 * What a graph records about the build that emitted it, relative to its directory: the build's working directory
 * (`ServerGraphBuildOptions.cwd`), and the source config as the real file and as given when that differs
 * (`sourceConfig`, `sourceConfigAliases`).
 */
function graphRelativeLocation(
	serverEntry: ServerGraphEntry,
	outdir: string,
): { cwd: string; sourceConfig?: string; sourceConfigAliases?: string[] } {
	const graphDir = realpathOfDirectory(outdir);
	const cwd = path.relative(graphDir, realpathOfDirectory(path.cwd()));
	const { sourceConfig } = serverEntry;
	if (!sourceConfig) return { cwd };
	const given = path.resolve(sourceConfig);
	const real = fileSystem.exists(given) ? fileSystem.realpath(given) : given;
	return {
		cwd,
		sourceConfig: path.relative(graphDir, real),
		sourceConfigAliases: given === real ? [] : [path.relative(graphDir, given)],
	};
}

/** The modules of a server graph build, as a later build of new entries imports them. */
type EmittedChunks = {
	/** Each module emitted as its own chunk, by real source path, with its file relative to the output directory. */
	chunks: Map<string, string>;
	/** The files of {@link chunks} made from CommonJS; see `ServerGraphBuildOptions.commonJsFiles`. */
	commonJsFiles: Set<string>;
};

/** What one server graph build emitted; see {@link buildServerGraph}. */
export type ServerGraphBuildOutput = EmittedChunks & {
	buildResult: BuildSuccess;
	/** Each entry's source, relative to the app root, with its file, relative to the output directory. */
	modules: Record<string, string>;
	/** The views a module of `app.ts`'s or an Endpoint's graph imports. */
	views: Set<string>;
	/** Exported Component modules reachable from `app.ts` or Endpoints. */
	partials: Map<string, string[]>;
	/**
	 * The modules of the entry's graph a route or a View Reference's view reaches, which import real views, with one
	 * such entry that reaches each.
	 */
	sharedModules: ReadonlyMap<string, string>;
	/** The modules of the entry's graph that import a view, as a View Reference or, when shared, as the real view. */
	viewImporters: ReadonlySet<string>;
};

/**
 * Components exported by the server graph, so the build plans their partial assets without a Page around them.
 */
function collectPartialComponentModules(
	appConfig: EcoPagesAppConfig,
	entryGraph: ReadonlySet<string> | undefined,
	entryPath: string | undefined,
): Map<string, string[]> {
	const partials = new Map<string, string[]>();
	if (!entryGraph) return partials;
	for (const file of entryGraph) {
		if (
			!isExemptFromViewReference(file, { entryPath }) &&
			matchRoleSuffix(file) === undefined &&
			isScriptModule(file) &&
			findIntegrationForFile(appConfig.integrations, file) &&
			fileSystem.exists(file)
		) {
			const exports = getPartialComponentExports(file, fileSystem.readFileSync(file));
			if (exports.length > 0) partials.set(file, exports);
		}
	}
	return partials;
}

/**
 * Builds the server graph of `entryPaths` and the server entry into `outdir`: one Rolldown build that keeps every
 * module its own content-hashed chunk, shared by `ecopages build` and `ecopages dev`.
 *
 * @remarks
 * A route that reaches a module of the server entry's graph that imports a view makes the build stop and run once
 * more with that module shared (X1). `sharedModules` starts the build with modules already known to be shared, such
 * as those a previous dev start found; one the entry's graph no longer holds is ignored. A second build that finds a
 * module the first did not means the build is not deterministic, and it fails.
 */
export async function buildServerGraph(
	appConfig: EcoPagesAppConfig,
	input: {
		entryPaths: readonly string[];
		outdir: string;
		serverEntry?: ServerGraphEntry;
		sharedModules?: ReadonlyMap<string, string>;
	},
): Promise<ServerGraphBuildOutput> {
	const { outdir, serverEntry } = input;
	const namedEntries = resolveNamedServerGraphEntries(serverEntry);
	const entryRecord: Record<string, string> = { ...namedEntries };
	for (const entryPath of input.entryPaths) {
		entryRecord[createSafeGraphEntryKey(entryPath, appConfig.rootDir)] = entryPath;
	}
	const views = new Set<string>();
	const ssrScripts = new Set<string>();
	const viewImporters = new Set<string>();
	const endpointEntries = input.entryPaths.filter((file) => matchRoleSuffix(file)?.role === 'api');
	const entryGraph = serverEntry
		? (await scanServerEntryGraph(appConfig, serverEntry.entryPath, outdir, endpointEntries)).modules
		: undefined;
	const entryPath = serverEntry ? path.resolve(serverEntry.entryPath) : undefined;
	const partials = collectPartialComponentModules(appConfig, entryGraph, entryPath);
	const routeEntries = () => [
		...Object.values(entryRecord).filter((file) => path.resolve(file) !== entryPath),
		...ssrScripts,
	];
	let found: ReadonlyMap<string, string> | undefined;
	const moduleFileProblems = new Set<string>();
	const moduleFiles = serverEntry?.serveConfig
		? await createModuleFilesOptions(appConfig, moduleFileProblems)
		: undefined;
	const buildGraph = (sharedModules: ReadonlyMap<string, string> | undefined) => {
		views.clear();
		ssrScripts.clear();
		viewImporters.clear();
		found = undefined;
		if (serverEntry) requireAppRuntime(appConfig).serverGraphPackagesOutsideRoot.clear();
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
					? {
							sourcemap: 'linked' as const,
							reportPackagesOutsideRoot: ({ output, warning }: { output: string; warning: string }) =>
								requireAppRuntime(appConfig).serverGraphPackagesOutsideRoot.set(output, warning),
							serverGraph: {
								entryPath: path.resolve(serverEntry.entryPath),
								endpointEntries,
								appRoot: appConfig.rootDir,
								...(serverEntry.serveConfig
									? {
											serveConfigSource: createServeConfigSource(
												createServeConfigData(appConfig, outdir),
											),
											configModule: serverEntry.sourceConfig,
											moduleFiles,
										}
									: {}),
								integrations: serverGraphIntegrations(appConfig),
								entryGraph,
								routeEntries,
								sharedModules,
								onSharedModules: (modules: ReadonlyMap<string, string>) => (found = modules),
								...graphRelativeLocation(serverEntry, outdir),
								onEntryGraphView: (file: string) => views.add(file),
								onEntryGraphViewImporter: (file: string) => viewImporters.add(file),
								onSsrScriptEntry: (file: string) => ssrScripts.add(file),
								onPackageImport: recordPackageImport(appConfig),
							},
						}
					: {}),
			}),
			'build',
		);
	};

	appLogger.debugTime('pagesUnifiedGraphBuild');
	let sharedModules = entryGraph
		? new Map([...(input.sharedModules ?? [])].filter(([module]) => entryGraph.has(realpathOf(module))))
		: new Map<string, string>();
	let buildResult = await buildGraph(sharedModules.size > 0 ? sharedModules : undefined);
	if (!buildResult.success && found) {
		sharedModules = new Map([...sharedModules, ...found]);
		buildResult = await buildGraph(sharedModules);
		if (!buildResult.success && found) {
			throw new Error(
				`ecopages: building with the shared modules found ${[...found.keys()].map((module) => toRootRelativePath(appConfig.rootDir, module)).join(', ')} shared as well; the server graph build is not deterministic.`,
			);
		}
	}
	appLogger.debugTimeEnd('pagesUnifiedGraphBuild');
	assertBuildSucceeded(buildResult, 'Pages unified graph build failed');
	moduleFileProblems.forEach((problem) => appLogger.warn(problem));

	return {
		buildResult,
		modules: collectEmittedServerModules(
			appConfig,
			buildResult,
			outdir,
			[...input.entryPaths, ...(namedEntries.app ? [namedEntries.app] : [])],
			{ reportedEntries: serverEntry ? [...views, ...ssrScripts, ...partials.keys()] : undefined },
		),
		views,
		partials,
		...readEmittedChunks(buildResult, outdir),
		sharedModules,
		viewImporters,
	};
}

function realpathOf(file: string): string {
	return fileSystem.exists(file) ? fileSystem.realpath(file) : path.resolve(file);
}

/** How a build of the graph `ecopages start` runs copies the files its modules name; `problems` gets the ones it does not. */
async function createModuleFilesOptions(
	appConfig: EcoPagesAppConfig,
	problems: Set<string>,
): Promise<ModuleFilesOptions> {
	const declared = await listDeclaredServerFiles(appConfig);
	return {
		serverFiles: declared.map((file) => path.resolve(appConfig.rootDir, file)),
		onProblem: (problem) => problems.add(problem),
	};
}

async function emitRolldownServerModules(
	appConfig: EcoPagesAppConfig,
	entryPaths: readonly string[],
	outdir: string,
	serverEntry: ServerGraphEntry | undefined,
	views: Set<string>,
	partials: Map<string, string[]>,
): Promise<Record<string, string>> {
	if (entryPaths.length === 0 && !serverEntry) return {};
	const graph = await buildServerGraph(appConfig, { entryPaths, outdir, serverEntry });
	for (const view of graph.views) views.add(view);
	for (const [file, exports] of graph.partials) partials.set(file, exports);
	if (serverEntry) {
		requireAppRuntime(appConfig).serverGraphChunks = { chunks: graph.chunks, commonJsFiles: graph.commonJsFiles };
	}
	return graph.modules;
}

/**
 * Keys every module the build compiled, so each package it bundled records its folder.
 *
 * @remarks
 * A plain helper of a linked package has no identity and is no entry, yet two folders that hold one
 * `<name>@<version>` would each give it the same key, so {@link SourceKeys.find} fails the build on the second.
 *
 * The copy of an installed module that an Integration compiles beside it, whose id has a query, gets no key: it stands
 * for a file that ordinary modules import from where it is installed, where two copies are no problem.
 *
 * @throws When two compiled modules come from two copies of one package version.
 */
function recordCompiledInputs(sourceKeys: SourceKeys, buildResult: BuildSuccess): void {
	for (const chunk of Object.values(buildResult.outputGraph)) {
		for (const module of chunk.modules) {
			if (!(module.includes('?') && module.includes('/node_modules/'))) sourceKeys.find(module);
		}
	}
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
	const { sourceKeys } = requireAppRuntime(appConfig);
	recordCompiledInputs(sourceKeys, buildResult);
	const modules: Record<string, string> = {};
	for (const entryPath of emittedEntries) {
		const compiledOutput = getBuildEntryOutput(buildResult, entryPath, appConfig.rootDir);
		if (!compiledOutput) {
			throw new Error(`Pages unified graph build produced no output for ${entryPath}`);
		}
		modules[sourceKeys.key(entryPath)] = toRootRelativePath(outdir, compiledOutput);
	}
	const reported = options.reportedEntries ? new Set(options.reportedEntries.map(realpathOf)) : undefined;
	for (const [outputPath, chunk] of Object.entries(buildResult.outputGraph)) {
		if (!chunk.isEntry || !chunk.facadeModuleId) continue;
		const facade = moduleSourceFile(chunk.facadeModuleId);
		if (reported && !reported.has(path.resolve(facade))) continue;
		modules[sourceKeys.key(facade)] ??= toRootRelativePath(outdir, outputPath);
	}
	return modules;
}

/** What {@link buildServerGraphEntries} emitted. */
export type ServerGraphEntriesOutput = EmittedChunks & {
	buildResult: BuildSuccess;
	/** Each new entry's source, relative to the app root, with its file, relative to the output directory. */
	modules: Record<string, string>;
};

/**
 * Builds `entryPaths`, Rolldown entries an emitted server graph lacks, into the graph's `outdir`, with every module
 * of `reuseModules` imported from the file the graph already emitted.
 *
 * @remarks
 * So the process keeps one instance of each module, and only new modules are written. A module of the server entry's
 * graph that imports views as View References is reused too, so the caller that cares, the dev graph, watches
 * `onReusedModule` for one (X1).
 *
 * A failed build has no closure to register, so the files it read are recorded to be watched: a fix may be in a linked
 * package, whose folder is watched only once a file in it is recorded. They come with the time the build began, so a fix
 * saved while it was still failing is noticed too.
 */
export async function buildServerGraphEntries(
	appConfig: EcoPagesAppConfig,
	input: {
		entryPaths: readonly string[];
		outdir: string;
		serverEntryPath: string;
		reuseModules: ReadonlyMap<string, string>;
		commonJsFiles: ReadonlySet<string>;
		sourceConfig?: string;
		/** Whether the `ssr: true` scripts the new entries declare join them; see `createSsrScriptEntriesPlugin`. */
		ssrScriptEntries?: boolean;
		onReusedModule?: (file: string) => void;
		/** Set for a graph `ecopages start` runs; see `ServerGraphBuildOptions.moduleFiles`. */
		moduleFiles?: ModuleFilesOptions;
		/**
		 * The number of this build in a process that builds modules again. It joins each file name, so the process runs
		 * a module that got the content of an earlier version back, instead of finding that version already loaded.
		 */
		revision?: number;
	},
): Promise<ServerGraphEntriesOutput> {
	const entrypoints: Record<string, string> = {};
	for (const entryPath of input.entryPaths) {
		entrypoints[createSafeGraphEntryKey(entryPath, appConfig.rootDir)] = entryPath;
	}
	const endpointEntries = input.entryPaths.filter((file) => matchRoleSuffix(file)?.role === 'api');
	const endpointEntrypoints: Record<string, string> = {};
	for (const endpoint of endpointEntries) {
		endpointEntrypoints[createSafeGraphEntryKey(endpoint, appConfig.rootDir)] = path.resolve(endpoint);
	}
	const entryGraph =
		endpointEntries.length > 0
			? (
					await scanEntryGraphModules(
						appConfig,
						input.serverEntryPath,
						input.outdir,
						endpointEntrypoints,
						endpointEntries,
					)
				).modules
			: new Set<string>();
	const ssrScripts = new Set<string>();
	const startedAt = Date.now();
	const buildResult = await requireBuildQueue(appConfig).build(
		createServerBuildRequest(appConfig, {
			entrypoints,
			outdir: input.outdir,
			splitting: true,
			preserveModules: true,
			preserveModulesRoot: appConfig.rootDir,
			naming: input.revision === undefined ? '[name]-[hash].[ext]' : `[name]-[hash]-${input.revision}.[ext]`,
			sourcemap: 'linked',
			ssrScriptEntries: input.ssrScriptEntries === true,
			serverGraph: {
				entryPath: input.serverEntryPath,
				endpointEntries,
				appRoot: appConfig.rootDir,
				integrations: serverGraphIntegrations(appConfig),
				entryGraph,
				routeEntries: () => [],
				reuseModules: input.reuseModules,
				commonJsFiles: input.commonJsFiles,
				moduleFiles: input.moduleFiles,
				onReusedModule: input.onReusedModule,
				onSsrScriptEntry: (file: string) => ssrScripts.add(file),
				onPackageImport: recordPackageImport(appConfig),
				...graphRelativeLocation(
					{ entryPath: input.serverEntryPath, sourceConfig: input.sourceConfig },
					input.outdir,
				),
			},
		}),
		'build',
	);
	if (!buildResult.success) {
		const { buildInputIndex } = requireBuildRuntime(appConfig);
		for (const file of buildResult.watchFiles ?? []) buildInputIndex.recordWatchPath(file, startedAt);
	}
	assertBuildSucceeded(buildResult, 'Server graph build of new entries failed');
	return {
		buildResult,
		modules: collectEmittedServerModules(appConfig, buildResult, input.outdir, input.entryPaths, {
			reportedEntries: [...ssrScripts],
		}),
		...readEmittedChunks(buildResult, input.outdir),
	};
}

/**
 * Adds to the emitted server graph the entries in `entryPaths` it does not hold yet, such as a view the server entry
 * registered by its path, which no build could see before `app.ts` ran.
 *
 * @remarks
 * Each new entry is built with every module the graph already holds imported from its emitted file
 * (`AppRuntime.serverGraphChunks`, {@link buildServerGraphEntries}). `server-modules.json` is written again with the
 * new entries.
 */
export async function emitMissingServerModules(
	appConfig: EcoPagesAppConfig,
	entryPaths: readonly string[],
	serverEntryPath: string,
): Promise<void> {
	const runtime = requireAppRuntime(appConfig);
	const manifest = runtime.productionServerModules;
	if (!manifest || !runtime.serverGraphChunks) return;
	const { chunks, commonJsFiles } = runtime.serverGraphChunks;
	const missing = uniqueEntryPaths(entryPaths).filter(
		(entryPath) => !(runtime.sourceKeys.key(entryPath) in manifest.modules),
	);
	if (missing.length === 0) return;
	const rolldownEntries = missing.filter((entryPath) => isRolldownServerModuleEntry(entryPath, appConfig));
	if (rolldownEntries.length > 0) {
		const moduleFileProblems = new Set<string>();
		const added = await buildServerGraphEntries(appConfig, {
			entryPaths: rolldownEntries,
			outdir: manifest.outdir,
			serverEntryPath,
			reuseModules: chunks,
			commonJsFiles,
			sourceConfig: runtime.serverGraph?.sourceConfig,
			moduleFiles: await createModuleFilesOptions(appConfig, moduleFileProblems),
		});
		moduleFileProblems.forEach((problem) => appLogger.warn(problem));
		Object.assign(manifest.modules, added.modules);
		for (const [source, file] of added.chunks) chunks.set(source, file);
		for (const file of added.commonJsFiles) commonJsFiles.add(file);
	}
	for (const htmlEntry of missing.filter((entryPath) => !isRolldownServerModuleEntry(entryPath, appConfig))) {
		const emitted = await emitCompiledPageModule(appConfig, htmlEntry, manifest.outdir);
		manifest.modules[emitted.sourceKey] = emitted.relativePath;
	}
	writeProductionServerModulesManifest(manifest);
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
	 * The server entry and config. With it the build is the server graph `ecopages start` runs: the entry and the serve
	 * config are entries with fixed names (`app.mjs`, `eco.serve.mjs`), and the entry's views become View References.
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
	const partials = new Map<string, string[]>();
	const modules = await emitRolldownServerModules(
		appConfig,
		uniqueEntryPaths(rolldownEntries),
		outdir,
		options.serverEntry,
		views,
		partials,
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
		views: [...views].map((view) => requireAppRuntime(appConfig).sourceKeys.key(view)).sort(),
		partials: Object.fromEntries(
			[...partials]
				.sort(([left], [right]) => left.localeCompare(right))
				.map(([file, exports]) => [requireAppRuntime(appConfig).sourceKeys.key(file), exports.sort()]),
		),
		templates: collectEmittedTemplates(appConfig, modules),
	};
	assignProductionServerModules(appConfig, manifest);
	writeProductionServerModulesManifest(manifest);

	appLogger.debug(`Emitted ${Object.keys(modules).length} production server modules`);
	return manifest;
}
