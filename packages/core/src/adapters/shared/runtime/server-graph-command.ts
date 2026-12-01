import { randomUUID } from 'node:crypto';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { loadEcoPagesConfig, loadEcoPagesConfigFromServerBundle } from '../../../config/load-eco-config.ts';
import { DEFAULT_ECO_CONFIG_FILENAME, resolveEcoConfigPath } from '../../../config/resolve-eco-config-path.ts';
import { registerPreparedServerGraphApp, type ServerGraph } from '../../../deployment/server-graph.ts';
import { resolveEntryFile, SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { createBuildAdapter, setupAppRuntimePlugins } from '../../../build/build-adapter.ts';
import { emitProductionServerModules, emitServerConfigGraph } from '../../../build/cache/pages-unified-graph-build.ts';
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

/**
 * Loads the config once from a build of it alone that keeps every module's source `import.meta`, to learn where the
 * build goes and what it copies there.
 *
 * @remarks
 * The config names the output folder, the project root and the `serverFiles`, so the graph cannot be emitted where it
 * runs before the config has run once. This first load reads files next to its modules at their source, as a source
 * run does; its app only supplies paths and the config graph's plugins, and is dropped. The build lands in the
 * config's own `node_modules`, so its package imports resolve as the config's do, in a folder of its own, since
 * project copies may share one `node_modules`.
 */
async function discoverConfig(sourceConfig: string): Promise<EcoPagesAppConfig> {
	const configDir = path.dirname(sourceConfig);
	const outdir = path.join(configDir, 'node_modules/.cache/ecopages-config', randomUUID());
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
	try {
		return await loadEcoPagesConfig({ configFile, globalScriptResolution: 'browser-build' });
	} finally {
		fileSystem.remove(outdir);
	}
}

/**
 * Runs `ecopages build`, or `ecopages preview` without `--serve-only`, in this one process.
 *
 * @remarks
 * Core is a package of its own that the graph, the config and every Worker share, so the build and the app it builds
 * run in one process with one core:
 *
 * 1. The config is loaded once to learn its paths ({@link discoverConfig}), then `<distDir>` is emptied.
 * 2. The config and the files it imports are emitted into `<distDir>/server` (`emitServerConfigGraph`), the declared
 *    `serverFiles` are copied beside them, and the config is loaded from there: that instance is the app's.
 * 3. The Processors are set up, once, and the rest of the server graph is emitted into the same folder. It emits the
 *    config's files again under the same names, so the process keeps one instance of each.
 * 4. The graph's `app.mjs` runs with the command's arguments. Its `createApp` takes the app prepared here
 *    (`registerPreparedServerGraphApp`), so the build loads no config and sets no Processor up again.
 *
 * The graph builds in place, where `ecopages start` runs it, and the build writes its deploy manifest last, so
 * `start` never takes a graph whose build failed. A failure removes the graph.
 */
export async function runServerGraphCommand(): Promise<void> {
	const sourceConfig = resolveCliConfig();
	const discovered = await discoverConfig(sourceConfig);
	const serverDir = getServerBundleOutputPaths(discovered).serverOutdir;
	const entryPath = path.resolve(discovered.rootDir, resolveEntryFile());
	const graph: ServerGraph = { dir: serverDir, buildId: randomUUID(), sourceConfig };
	requireAppRuntime(discovered).productionBuildId = graph.buildId ?? null;
	prepareExportDirectory(discovered);
	try {
		const configGraph = await emitServerConfigGraph(discovered, { entryPath, configPath: sourceConfig }, serverDir);
		await copyDeclaredServerFiles(discovered);
		const appConfig = await loadEcoPagesConfigFromServerBundle({ globalScriptResolution: 'browser-build' }, graph);
		const runtime = requireAppRuntime(appConfig);
		runtime.serverGraph = graph;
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
			serverEntry: { entryPath, configPath: sourceConfig, configGraph },
		});
		writeProductionRouteList(appConfig, router.templateRoutes);
		registerPreparedServerGraphApp(serverDir, appConfig);
		await import(path.toFileUrl(path.join(serverDir, SERVER_BUNDLE_FILENAME)).href);
	} catch (error) {
		if (fileSystem.exists(serverDir)) fileSystem.remove(serverDir);
		throw error;
	}
}
