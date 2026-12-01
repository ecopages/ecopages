import { randomUUID } from 'node:crypto';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { loadEcoPagesConfig } from '../../../config/load-eco-config.ts';
import { DEFAULT_ECO_CONFIG_FILENAME, resolveEcoConfigPath } from '../../../config/resolve-eco-config-path.ts';
import { registerPreparedServerGraphApp } from '../../../deployment/server-graph.ts';
import { resolveEntryFile, SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { createBuildAdapter, setupAppRuntimePlugins } from '../../../build/build-adapter.ts';
import { emitProductionServerModules } from '../../../build/cache/pages-unified-graph-build.ts';
import { writeProductionRouteList } from '../../../build/production-route-list.ts';
import { copyDeclaredServerFiles } from '../../../build/copy-server-files.ts';
import { getServerBundleOutputPaths } from '../../../build/server-bundle-deploy-manifest.ts';
import { assertBuildSucceeded } from '../../../build/build-log.ts';
import { getBuildEntryOutput } from '../../../build/build-graph.ts';
import { resolveTranspileOptions } from '../../../build/runtime/build-environment-options.ts';
import { createPreserveImportMetaPlugin } from '../../../build/preserve-import-meta-transform.ts';
import { createAliasResolverPlugin } from '../../../plugins/alias-resolver-plugin.ts';
import { prepareExportDirectory } from './server-static-builder.ts';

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

/** Where the config graphs of the builds of the config in `configDir` go, one folder per build. */
function configGraphCacheDir(configDir: string): string {
	return path.join(configDir, 'node_modules/.cache/ecopages-config');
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
 * Removes the config graph folders of builds whose process is gone.
 *
 * @remarks
 * Each build names its folder after its process id and removes it when it is done; a build that was killed, as a
 * `SIGKILL` does, leaves it behind. The folder of a build that still runs, such as another copy of the project that
 * shares this `node_modules`, stays.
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
 * lands in the config's own `node_modules`, so its package imports resolve as the config's do, in a folder of its
 * own, since project copies may share one `node_modules`. It stays until the build is done, since the Lit
 * static-render worker loads the config from it (`absolutePaths.config`).
 */
async function loadConfigGraph(sourceConfig: string, outdir: string): Promise<EcoPagesAppConfig> {
	const configDir = path.dirname(sourceConfig);
	const result = await createBuildAdapter().build({
		environment: 'server',
		root: configDir,
		...resolveTranspileOptions('server'),
		minify: false,
		externalPackages: true,
		entrypoints: { 'eco.config': sourceConfig },
		outdir,
		plugins: [createAliasResolverPlugin(configDir), createPreserveImportMetaPlugin(outdir, configDir)],
	});
	assertBuildSucceeded(result, `Could not build ${path.relative(path.cwd(), sourceConfig)}`);
	const configFile = getBuildEntryOutput(result, sourceConfig, configDir);
	if (!configFile) throw new Error(`Building ${sourceConfig} produced no config module.`);
	return await loadEcoPagesConfig({ configFile, globalScriptResolution: 'browser-build' });
}

/**
 * Runs `ecopages build`, or `ecopages preview` without `--serve-only`, in this one process.
 *
 * @remarks
 * Core is a package of its own that the graph, the config and every Worker share, so the build and the app it builds
 * run in one process with one core:
 *
 * 1. The config graph is built and loaded ({@link loadConfigGraph}); that app is the one the build runs.
 * 2. `<distDir>` is emptied, the Processors are set up, once, and the server graph is emitted into `<distDir>/server`,
 *    with its own `eco.config.mjs` for `ecopages start`. The declared `serverFiles` are copied beside it.
 * 3. The graph's `app.mjs` runs with the command's arguments. Its `createApp` and `loadEcoPagesConfig` take the app
 *    prepared here (`registerPreparedServerGraphApp`), so the build loads no config and sets no Processor up again.
 *
 * A module that both the config and the app import is loaded once from each graph in this process: the config's
 * build keeps source `import.meta`, the server graph the emitted one, as `ecopages start` runs it. The graph builds
 * in place, and the build writes its deploy manifest last, so `start` never takes a graph whose build failed. A
 * failure removes the graph.
 */
export async function runServerGraphCommand(): Promise<void> {
	const sourceConfig = resolveCliConfig();
	const cacheDir = configGraphCacheDir(path.dirname(sourceConfig));
	removeStaleConfigGraphs(cacheDir);
	const configGraphDir = path.join(cacheDir, `${process.pid}-${randomUUID()}`);
	try {
		await buildFromConfigGraph(sourceConfig, configGraphDir);
	} finally {
		if (fileSystem.exists(configGraphDir)) fileSystem.remove(configGraphDir);
	}
}

/** Builds from the config graph in `configGraphDir`; resolves once the graph's `app.mjs` finished its build. */
async function buildFromConfigGraph(sourceConfig: string, configGraphDir: string): Promise<void> {
	const appConfig = await loadConfigGraph(sourceConfig, configGraphDir);
	const serverDir = getServerBundleOutputPaths(appConfig).serverOutdir;
	const entryPath = path.resolve(appConfig.rootDir, resolveEntryFile());
	prepareExportDirectory(appConfig);
	const runtime = requireAppRuntime(appConfig);
	runtime.serverGraph = { dir: serverDir, buildId: randomUUID(), sourceConfig };
	try {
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
			serverEntry: { entryPath, configPath: sourceConfig },
		});
		writeProductionRouteList(appConfig, router.templateRoutes);
		await copyDeclaredServerFiles(appConfig);
		registerPreparedServerGraphApp(serverDir, appConfig);
		await import(path.toFileUrl(path.join(serverDir, SERVER_BUNDLE_FILENAME)).href);
	} catch (error) {
		if (fileSystem.exists(serverDir)) fileSystem.remove(serverDir);
		throw error;
	}
}
