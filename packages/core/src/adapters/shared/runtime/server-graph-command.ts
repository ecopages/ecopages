import { randomUUID } from 'node:crypto';
import * as nodeModule from 'node:module';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { GlobalScriptResolution } from '../../../config/assembly/app-runtime.ts';
import { loadEcoPagesConfig } from '../../../config/load-eco-config.ts';
import { DEFAULT_ECO_CONFIG_FILENAME, resolveEcoConfigPath } from '../../../config/resolve-eco-config-path.ts';
import { registerPreparedServerGraphApp, wasServerGraphStarted } from '../../../deployment/server-graph.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { resolveEntryFile, SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { createBuildAdapter, setupAppRuntimePlugins } from '../../../build/build-adapter.ts';
import { emitProductionServerModules, scanServerEntryViews } from '../../../build/cache/pages-unified-graph-build.ts';
import { writeProductionRouteList } from '../../../build/production-route-list.ts';
import { copyDeclaredServerFiles } from '../../../build/copy-server-files.ts';
import { getServerBundleOutputPaths } from '../../../build/server-bundle-deploy-manifest.ts';
import { SERVER_BUNDLE_MANIFEST_FILENAME } from '../../../deployment/production-bundle.ts';
import { SERVER_MODULES_MANIFEST_FILENAME } from '../../../build/server/server-modules-manifest.ts';
import { assertBuildSucceeded } from '../../../build/build-log.ts';
import { collectBuildEntryInputPaths, getBuildEntryOutput } from '../../../build/build-graph.ts';
import { resolveTranspileOptions } from '../../../build/runtime/build-environment-options.ts';
import { createPreserveImportMetaPlugin } from '../../../build/preserve-import-meta-transform.ts';
import { createAliasResolverPlugin } from '../../../plugins/alias-resolver-plugin.ts';
import { findIntegrationForFile } from '../../../plugins/find-integration-for-file.ts';
import { createBuildHost, prepareExportDirectory } from './server-static-builder.ts';
import { createDevHost } from '../../../dev.ts';
import { DevServerGraph } from '../../../build/server/dev-server-graph.ts';
import { restartsOnServerChange } from '../../../dev/development-restart.ts';
import { readEntryMode } from '../../../utils/parse-cli-args.ts';

export { isViewModule } from '../../../build/server/view-module.ts';

/** The folder under `<workDir>` that holds the graph of each dev process. */
export const DEV_SERVER_GRAPH_DIR = 'server-graph';

/**
 * The config file the `ecopages` CLI chose: `--config`, `ECOPAGES_CONFIG_FILE`, or `eco.config.ts`.
 *
 * @remarks
 * Under the CLI the config is a file the CLI resolves, so the build never runs the entry to find it: `app.ts` is
 * evaluated once per build, from the graph. A `createApp({ configFile })` naming another file fails there.
 */
function resolveCliConfig(): string {
	const configFile = resolveEcoConfigPath({ required: false });
	if (!configFile) {
		throw new Error(
			`ecopages found no ${DEFAULT_ECO_CONFIG_FILENAME} in ${path.cwd()}. Under the ecopages CLI the config is the file the CLI resolves: move an inline createApp({ userConfig }) into eco.config.ts, or pass --config <file> or set ECOPAGES_CONFIG_FILE; createApp({ configFile }) does not choose it.`,
		);
	}
	return configFile;
}

/**
 * Where the config graphs of the builds of the config in `configDir` go, one folder per build: the cache of the nearest
 * `node_modules` at or above `configDir`.
 *
 * @remarks
 * The config graph keeps packages external, so its bare imports must resolve as the config's do. Node resolves them
 * from the nearest `node_modules` up the tree, so a graph in that folder's `.cache` resolves the same packages, and a
 * config in a folder without one, such as `config/site.config.ts`, leaves no `node_modules` in the source tree. With
 * none above, nothing resolves either way, and the graph goes beside the config.
 */
export function configGraphCacheDir(configDir: string): string {
	for (let dir = configDir; ; dir = path.dirname(dir)) {
		const modules = path.join(dir, 'node_modules');
		if (fileSystem.exists(modules)) return path.join(modules, '.cache/ecopages-config');
		if (path.dirname(dir) === dir) return path.join(configDir, 'node_modules/.cache/ecopages-config');
	}
}

function isProcessAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM';
	}
}

/**
 * Removes the folders in `cacheDir` of processes that are gone: config graphs, and the graphs of dev processes.
 *
 * @remarks
 * Each process names its folder after its process id and removes it when it is done; a process that was killed, as a
 * `SIGKILL` or `taskkill /F` does, leaves it behind. The folder of a process that still runs, such as another copy of
 * the project that shares this `node_modules`, or another dev server on the same project, stays.
 */
export function removeStaleConfigGraphs(cacheDir: string): void {
	if (!fileSystem.exists(cacheDir)) return;
	for (const entry of fileSystem.readdir(cacheDir)) {
		const pid = Number.parseInt(entry.name, 10);
		if (Number.isInteger(pid) && pid > 0 && isProcessAlive(pid)) continue;
		fileSystem.remove(path.join(cacheDir, entry.name));
	}
}

/**
 * Loads the config from a build of it alone that keeps every module's source `import.meta`: the config graph.
 *
 * @remarks
 * The config describes the project at its source, and the build runs it there: `rootDir: import.meta.dirname`, or a
 * Markdown plugin that finds snippets next to its own file, name the source tree, as a source run does. The config
 * names the output folder too, so it must run before anything is emitted where `ecopages start` runs it. The build
 * lands in the nearest `node_modules` of the config ({@link configGraphCacheDir}), so its package imports resolve as
 * the config's do, in a folder of its own, since project copies may share one `node_modules`. It stays until the build is done, since the Lit
 * static-render worker loads the config from it (`absolutePaths.configModule`).
 *
 * @param globalScriptResolution - `'browser-build'` for a build, whose browser build resolves global scripts;
 * `'activation'` for dev, which serves them from the dev transform server.
 */
export async function loadConfigGraph(
	sourceConfig: string,
	outdir: string,
	globalScriptResolution: GlobalScriptResolution,
): Promise<EcoPagesAppConfig> {
	const configDir = path.dirname(sourceConfig);
	const result = await createBuildAdapter().build({
		environment: 'server',
		root: configDir,
		...resolveTranspileOptions('server'),
		minify: false,
		externalPackages: true,
		entrypoints: { 'eco.config': sourceConfig },
		outdir,
		plugins: [
			createAliasResolverPlugin(configDir),
			createPreserveImportMetaPlugin(outdir, configDir, { everyModule: true }),
		],
	});
	assertBuildSucceeded(result, `Could not build ${path.relative(path.cwd(), sourceConfig)}`);
	const configFile = getBuildEntryOutput(result, sourceConfig, configDir);
	if (!configFile) throw new Error(`Building ${sourceConfig} produced no config module.`);
	return await loadEcoPagesConfig({
		configFile,
		globalScriptResolution,
		source: { configFile: sourceConfig, moduleFiles: collectBuildEntryInputPaths(result, sourceConfig, configDir) },
	});
}

/**
 * The views `entryPath`'s import graph imports, each with the name of its Integration: the files the server graph
 * build turns into View References, found by its own scan of the entry. `undefined` when there is no config.
 *
 * @remarks
 * For a runtime that loads the entry from source: the Bun preload runs it in a process of its own
 * (`ecopages/bin/scan-entry-views.js`). It finalizes the config, and the entry's `createApp` finalizes the config's
 * plugin instances again, which fails in one process, for an instance a compiled dependency constructs too.
 *
 * The config's output and work folders are a folder of the scan's own in the config graph cache, removed when the
 * scan is done, or by the sweep of the next scan, build or dev start when its process was killed
 * ({@link removeStaleConfigGraphs}). Each Processor gets a context in those folders and no `setup()`: a plugin that
 * resolves a Processor's module, such as `ecopages:content/<collection>`, generates it there, never in the folders a
 * running dev server or build uses.
 */
export async function scanSourceEntryViews(entryPath: string): Promise<Map<string, string> | undefined> {
	const sourceConfig = resolveEcoConfigPath({ required: false });
	if (!sourceConfig) return undefined;
	const cacheDir = configGraphCacheDir(path.dirname(sourceConfig));
	removeStaleConfigGraphs(cacheDir);
	const scanDir = path.join(cacheDir, `${process.pid}-${randomUUID()}`);
	try {
		const appConfig = await loadEcoPagesConfig({
			configFile: sourceConfig,
			directories: { distDir: path.join(scanDir, 'dist'), workDir: path.join(scanDir, 'work') },
		});
		for (const processor of appConfig.processors.values()) processor.setContext(appConfig);
		const views = new Map<string, string>();
		for (const file of await scanServerEntryViews(appConfig, entryPath)) {
			const owner = findIntegrationForFile(appConfig.integrations, file);
			if (owner) views.set(file, owner.name);
		}
		return views;
	} finally {
		fileSystem.remove(scanDir);
	}
}

/** What a build leaves behind when its process exits. */
export type ServerGraphLease = { configGraphDir: string; serverDir?: string; buildId: string };

/**
 * Removes what a build made only for itself once its process is done: the config graph, and a server graph that holds
 * no deploy manifest, so a failed or static-only build leaves no `<distDir>/server/`.
 *
 * @remarks
 * Runs when the process ends, after `app.mjs` and whatever it imported later have finished, since a module may
 * still load a chunk of the graph after `app.start()` returned: when it exits, or when SIGINT, SIGTERM or SIGHUP
 * ends it, as a test runner or a terminal stops `ecopages preview`, which serves from the graph until then. A process
 * ended by SIGKILL, or forcibly on Windows, leaves the graph, which the next build or preview empties with the rest
 * of `<distDir>`; with no deploy manifest, `ecopages start` does not take it. A graph with a deploy manifest is a
 * finished build, even when the preview that served it then failed. A graph another build wrote since (`server-modules.json` names
 * another build id) is that build's to keep.
 */
export function releaseServerGraph(lease: ServerGraphLease): void {
	if (fileSystem.exists(lease.configGraphDir)) fileSystem.remove(lease.configGraphDir);
	const { serverDir } = lease;
	if (!serverDir || !fileSystem.exists(serverDir)) return;
	if (fileSystem.exists(path.join(serverDir, SERVER_BUNDLE_MANIFEST_FILENAME))) return;
	const modulesManifest = path.join(serverDir, SERVER_MODULES_MANIFEST_FILENAME);
	if (fileSystem.exists(modulesManifest)) {
		const { buildId } = JSON.parse(fileSystem.readFileSync(modulesManifest).toString()) as { buildId?: string };
		if (buildId !== lease.buildId) return;
	}
	fileSystem.remove(serverDir);
}

/**
 * Makes `entryPath`, the file the runtime runs as the main module, the graph's `app.mjs`.
 *
 * @remarks
 * The CLI names `<folder>/app.mjs` before the config, and so `<distDir>`, is known, since Bun resolves the main
 * module before its preloads run. The folder becomes a link to the graph's directory: a junction on Windows, which
 * needs no privilege, and a symbolic link elsewhere. The runtime reads the entry through it, from the real path, so
 * `app.mjs` runs as the process's main module, from its own URL, as the source entry did (`import.meta.main`).
 * `process.argv[1]` becomes that real path too, in native form, so a main-module check that compares it with
 * `fileURLToPath(import.meta.url)` holds, and code that derives paths from it sees the graph, not the placeholder.
 */
function linkServerGraphEntry(entryPath: string, serverDir: string): void {
	if (path.basename(entryPath) !== SERVER_BUNDLE_FILENAME) {
		throw new Error(`The server graph entry must be named ${SERVER_BUNDLE_FILENAME}, but it is ${entryPath}.`);
	}
	const entryDir = path.dirname(entryPath);
	if (fileSystem.exists(entryDir)) fileSystem.remove(entryDir);
	fileSystem.linkDirectory(serverDir, entryDir);
	const graphEntry = fileSystem.realpath(path.join(serverDir, SERVER_BUNDLE_FILENAME));
	process.argv[1] = path.toNative(graphEntry);
	if (!process.versions.bun) resolveEntryToGraph(entryPath, graphEntry);
}

/**
 * Makes Node resolve the placeholder entry to the graph's `app.mjs` by its real path.
 *
 * @remarks
 * Node 26 resolves the main module before the `--import` preloads run, and Node caches the real path of each folder
 * it resolves through. The placeholder's folder was then a folder of its own, so after the link Node would still
 * load the entry from the temporary folder, where the graph's bare imports, such as `@ecopages/core`, find no
 * `node_modules`. The hook resolves the entry, in the spelling given and in its real spelling, to the graph's real
 * path, as Node 24 does when it resolves the main module after the preloads, and then removes itself.
 */
function resolveEntryToGraph(entryPath: string, graphEntry: string): void {
	const entryDir = path.dirname(entryPath);
	const realEntry = path.join(
		fileSystem.realpath(path.dirname(entryDir)),
		path.basename(entryDir),
		path.basename(entryPath),
	);
	const entryUrls = new Set([path.toFileUrl(entryPath).href, path.toFileUrl(realEntry).href]);
	const graphUrl = path.toFileUrl(graphEntry).href;
	const hooks = nodeModule.registerHooks({
		resolve(specifier, context, nextResolve) {
			if (!entryUrls.has(specifier)) return nextResolve(specifier, context);
			hooks.deregister();
			return { url: graphUrl, shortCircuit: true };
		},
	});
}

/**
 * Fails the command when the graph's app never started its build or preview, so `ecopages build` never passes
 * without building.
 *
 * @remarks
 * Runs when the process exits. `app.mjs` may finish without calling `app.start()`, for example behind a condition
 * that does not hold under the CLI; nothing was built then.
 */
function assertServerGraphStarted(serverDir: string): void {
	if (process.exitCode !== undefined && process.exitCode !== 0) return;
	if (wasServerGraphStarted(serverDir)) return;
	const command = readEntryMode() === 'preview' ? 'preview' : 'build';
	appLogger.error(
		`ecopages ${command}: app.mjs finished, but app.start() never ran, so nothing was built. Call app.start() when the entry runs: check that the condition around it, such as a main-module check or an environment variable, holds under ecopages ${command}.`,
	);
	process.exitCode = 1;
}

/**
 * Prepares `ecopages build`, or `ecopages preview` without `--serve-only`, before the runtime runs the graph's
 * `app.mjs` as the main module of this one process: a preload, run with `--import` on Node and `--preload` on Bun.
 *
 * @remarks
 * Core is a package of its own that the graph, the config and every Worker share, so the build and the app it builds
 * run in one process with one core:
 *
 * 1. The config graph is built and loaded ({@link loadConfigGraph}); that app is the one the build runs.
 * 2. `<distDir>` is emptied, the Processors are set up, once, and the server graph is emitted into `<distDir>/server`,
 *    with the serve config `eco.serve.mjs` that `ecopages start` loads instead of the config. The declared `serverFiles` are copied beside it.
 * 3. The app is handed to the graph with the build host (`registerPreparedServerGraphApp`, `createBuildHost`) and
 *    `entryPath` becomes the graph's `app.mjs`
 *    ({@link linkServerGraphEntry}). The runtime then runs it with the command's arguments; its `createApp` and
 *    `loadEcoPagesConfig` take the prepared app, so the build loads no config and sets no Processor up again.
 *
 * A module that both the config and the app import is loaded once from each graph in this process: the config's
 * build keeps source `import.meta`, the server graph the emitted one, as `ecopages start` runs it. The graph builds
 * in place, and the build writes its deploy manifest last, so `start` never takes a graph whose build failed. What
 * the build made for itself goes when the process ends ({@link releaseServerGraph}).
 */
export async function prepareServerGraphEntry(entryPath: string): Promise<void> {
	const sourceConfig = resolveCliConfig();
	const cacheDir = configGraphCacheDir(path.dirname(sourceConfig));
	removeStaleConfigGraphs(cacheDir);
	const lease: ServerGraphLease = {
		configGraphDir: path.join(cacheDir, `${process.pid}-${randomUUID()}`),
		buildId: randomUUID(),
	};
	process.once('exit', () => {
		if (lease.serverDir) assertServerGraphStarted(lease.serverDir);
	});
	onProcessEnd(() => releaseServerGraph(lease));
	const appConfig = await loadConfigGraph(sourceConfig, lease.configGraphDir, 'browser-build');
	const serverDir = getServerBundleOutputPaths(appConfig).serverOutdir;
	const entry = path.resolve(path.cwd(), resolveEntryFile());
	prepareExportDirectory(appConfig);
	lease.serverDir = serverDir;
	const runtime = requireAppRuntime(appConfig);
	runtime.serverGraph = { dir: serverDir, cwd: path.cwd(), buildId: lease.buildId, sourceConfig };
	await setupAppRuntimePlugins({ appConfig });
	runtime.exportPrepared = true;
	const router = new RouteRegistry({
		pagesDir: appConfig.absolutePaths.pagesDir,
		appConfig,
		origin: appConfig.baseUrl,
		templatesExt: appConfig.templatesExt,
		buildMode: true,
		pageModuleAdapter: {
			loadPageModule: async () => {
				throw new Error('Emitting the server graph does not load Pages.');
			},
		},
	});
	await router.init();
	await emitProductionServerModules({
		appConfig,
		router,
		outdir: serverDir,
		serverEntry: { entryPath: entry, sourceConfig, serveConfig: true },
	});
	writeProductionRouteList(appConfig, router.templateRoutes);
	await copyDeclaredServerFiles(appConfig);
	registerPreparedServerGraphApp(serverDir, appConfig, createBuildHost());
	linkServerGraphEntry(entryPath, serverDir);
}

const TERMINATING_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/**
 * Runs `cleanup` once when the process ends: when it exits, or when a signal ends it.
 *
 * @remarks
 * A signal nothing else listens for ends the process without an `exit` event, as the CLI's forwarded SIGTERM does to
 * a dev child. So `cleanup` also runs on such a signal, which is then sent again with no listener left, and ends the
 * process as it would have. When the app listens for the signal itself, its listener decides when the process exits,
 * and `cleanup` runs then.
 */
function onProcessEnd(cleanup: () => void): void {
	let done = false;
	const run = () => {
		if (done) return;
		done = true;
		cleanup();
	};
	process.once('exit', run);
	const handlers = new Map<NodeJS.Signals, () => void>();
	for (const signal of TERMINATING_SIGNALS) {
		const onSignal = () => {
			for (const other of TERMINATING_SIGNALS) process.off(other, handlers.get(other)!);
			if (process.listenerCount(signal) > 0) return;
			run();
			process.kill(process.pid, signal);
		};
		handlers.set(signal, onSignal);
		process.on(signal, onSignal);
	}
}

/**
 * Prepares `ecopages dev` before the runtime runs the dev graph's `app.mjs` as the main module of the dev child: the
 * preload of {@link prepareServerGraphEntry}, without what only an export does.
 *
 * @remarks
 * 1. The config graph is built and loaded ({@link loadConfigGraph}); that app is the dev app. It records the source
 *    config and the project files it imports, so an edit to either restarts the child.
 * 2. The Processors are set up, once, so virtual modules such as `ecopages:content/posts` have their data.
 * 3. `app.ts`'s graph is built into `<workDir>/server-graph/<pid>-<uuid>/` (`DevServerGraph`), a folder of this
 *    process's own, so two dev servers on one project never share files; it goes when the process exits, and the
 *    folders of dead processes go at the next start. Routes join the graph on their first request. Nothing removes
 *    the folder while the process lives, a restart included, which exits the child, so no graph build can still be
 *    writing into it and the build queue needs no draining first.
 * 4. The app is handed to the graph with the dev host (`createDevHost`), and `entryPath` becomes the graph's
 *    `app.mjs`, as for a build.
 *
 * Node applies the linked source maps the graph is emitted with, so a stack names the source files, as it did when
 * dev ran the source through tsx.
 */
export async function prepareDevServerGraphEntry(entryPath: string): Promise<void> {
	process.setSourceMapsEnabled(true);
	const sourceConfig = resolveCliConfig();
	const cacheDir = configGraphCacheDir(path.dirname(sourceConfig));
	removeStaleConfigGraphs(cacheDir);
	const configGraphDir = path.join(cacheDir, `${process.pid}-${randomUUID()}`);
	let graphDir: string | undefined;
	onProcessEnd(() => {
		for (const dir of [configGraphDir, graphDir]) if (dir && fileSystem.exists(dir)) fileSystem.remove(dir);
	});
	const appConfig = await loadConfigGraph(sourceConfig, configGraphDir, 'activation');
	const graphRoot = path.join(appConfig.absolutePaths.workDir, DEV_SERVER_GRAPH_DIR);
	removeStaleConfigGraphs(graphRoot);
	graphDir = path.join(graphRoot, `${process.pid}-${randomUUID()}`);
	fileSystem.ensureDir(graphDir);
	const runtime = requireAppRuntime(appConfig);
	runtime.serverGraph = { dir: graphDir, cwd: path.cwd(), sourceConfig };
	await setupAppRuntimePlugins({ appConfig });
	const graph = new DevServerGraph(appConfig, {
		outdir: graphDir,
		serverEntryPath: path.resolve(path.cwd(), resolveEntryFile()),
		sourceConfig,
		restartOnChange: restartsOnServerChange(),
	});
	runtime.devServerGraph = graph;
	await graph.start();
	registerPreparedServerGraphApp(graphDir, appConfig, createDevHost());
	linkServerGraphEntry(entryPath, graphDir);
}
