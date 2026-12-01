import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { loadEcoPagesConfig } from '../../../config/load-eco-config.ts';
import { DEFAULT_ECO_CONFIG_FILENAME, resolveEcoConfigPath } from '../../../config/resolve-eco-config-path.ts';
import { resolveEntryFile } from '../../../utils/resolve-entry-file.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { setupAppRuntimePlugins } from '../../../build/build-adapter.ts';
import { emitProductionServerModules } from '../../../build/cache/pages-unified-graph-build.ts';
import { writeProductionRouteList } from '../../../build/production-route-list.ts';
import { copyDeclaredServerFiles } from '../../../build/copy-server-files.ts';
import { getServerBundleOutputPaths } from '../../../build/server-bundle-deploy-manifest.ts';
import {
	serverGraphStagingDir,
	serverGraphStagingRoot,
	SERVER_GRAPH_RESULT_ENV,
	writePreparedServerGraph,
	type PreparedServerGraph,
} from '../../../build/server-graph-launch.ts';

/**
 * Emits the production server graph from source, for a build that then renders from it in another process.
 *
 * @remarks
 * Runs in its own process with the config the CLI chose, and never runs the entry. The graph bundles its own core,
 * so the source core loaded here must never share an isolate with it. The graph lands in a staging directory beside `<distDir>` (`serverGraphStagingDir`),
 * outside the directory the build empties. The route list and the declared `serverFiles` are written beside it, so
 * the build registers the same routes, and a file the config's imports read while the build loads the config is
 * already there. The CLI
 * publishes the directory or removes it once the build exits (`publishServerGraph`).
 */
export async function prepareServerGraph(options: {
	appConfig: EcoPagesAppConfig;
	entryFile: string;
}): Promise<PreparedServerGraph> {
	const { appConfig } = options;
	const runtime = requireAppRuntime(appConfig);
	const distServerDir = getServerBundleOutputPaths(appConfig).serverOutdir;
	const stagingRoot = serverGraphStagingRoot(distServerDir);
	if (fileSystem.exists(stagingRoot)) fileSystem.remove(stagingRoot);
	const serverDir = serverGraphStagingDir(distServerDir);
	runtime.serverGraphOutdir = serverDir;

	await setupAppRuntimePlugins({ appConfig });
	const router = new RouteRegistry({
		pagesDir: appConfig.absolutePaths.pagesDir,
		appConfig,
		origin: appConfig.baseUrl,
		templatesExt: appConfig.templatesExt,
		buildMode: true,
		pageModuleAdapter: {
			loadPageModule: async () => {
				throw new Error('Preparing the server graph does not load Pages.');
			},
		},
	});
	await router.init();

	await emitProductionServerModules({
		appConfig,
		router,
		outdir: serverDir,
		serverEntry: {
			entryPath: path.resolve(appConfig.rootDir, options.entryFile),
			configPath: appConfig.absolutePaths.config,
		},
	});
	writeProductionRouteList(appConfig, router.templateRoutes);
	await copyDeclaredServerFiles(appConfig);
	return { serverDir, distServerDir };
}

/**
 * Loads the config the `ecopages` CLI chose: `--config`, `ECOPAGES_CONFIG_FILE`, or `eco.config.ts`.
 *
 * @remarks
 * Under the CLI the config is a file the CLI resolves, so preparing never runs the entry: `app.ts` is evaluated once
 * per build, by the graph. A `createApp({ configFile })` naming another file fails when the graph runs.
 */
async function loadCliConfig(): Promise<EcoPagesAppConfig> {
	const configFile = resolveEcoConfigPath({ required: false });
	if (!configFile) {
		throw new Error(
			`ecopages found no ${DEFAULT_ECO_CONFIG_FILENAME} in ${path.cwd()}. Under the ecopages CLI the config is the file the CLI resolves: move an inline createApp({ userConfig }) into eco.config.ts, or pass --config <file> or set ECOPAGES_CONFIG_FILE; createApp({ configFile }) does not choose it.`,
		);
	}
	return await loadEcoPagesConfig({ configFile, globalScriptResolution: 'browser-build' });
}

/**
 * Prepares the server graph from the config the CLI chose, for `ecopages build` and `ecopages preview`, and writes
 * where it went to the file `ECOPAGES_SERVER_GRAPH_RESULT` names.
 */
export async function runServerGraphPreparation(): Promise<void> {
	const resultFile = process.env[SERVER_GRAPH_RESULT_ENV];
	if (!resultFile) throw new Error(`${SERVER_GRAPH_RESULT_ENV} must name the file that receives the prepared graph.`);
	const appConfig = await loadCliConfig();
	writePreparedServerGraph(resultFile, await prepareServerGraph({ appConfig, entryFile: resolveEntryFile() }));
}
