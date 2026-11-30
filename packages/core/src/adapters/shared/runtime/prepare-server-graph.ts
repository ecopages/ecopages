import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { loadEcoPagesConfig } from '../../../config/load-eco-config.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { setupAppRuntimePlugins } from '../../../build/build-adapter.ts';
import { emitProductionServerModules } from '../../../build/cache/pages-unified-graph-build.ts';
import { writeProductionRouteList } from '../../../build/production-route-list.ts';
import { getServerBundleOutputPaths } from '../../../build/server-bundle-deploy-manifest.ts';
import {
	serverGraphStagingDir,
	serverGraphStagingRoot,
	writeServerGraphDiscovery,
	type PreparedServerGraph,
} from '../../../build/server-graph-launch.ts';

/**
 * Emits the production server graph from source, for a build that then renders from it in another process.
 *
 * @remarks
 * Runs in its own process: it loads the source config and core, and the graph bundles its own core, so the two must
 * never share an isolate. The graph lands in a staging directory beside `<distDir>` (`serverGraphStagingDir`),
 * outside the directory the build empties. The route list is written beside it, so the build registers the same routes. The CLI
 * publishes the directory or removes it once the build exits (`publishServerGraph`).
 */
export async function prepareServerGraph(options: { entryFile: string }): Promise<PreparedServerGraph> {
	const appConfig = await loadEcoPagesConfig({ globalScriptResolution: 'browser-build' });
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
	writeServerGraphDiscovery(serverDir, appConfig.rootDir);
	return { serverDir, distServerDir };
}
