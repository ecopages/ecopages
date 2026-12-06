import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from './internal-types.ts';
import type { LoadEcoPagesConfigOptions } from './user-config-types.ts';
import type { ServeConfig } from '../deployment/serve-config.ts';
import { finalizeServeConfig } from './assembly/finalize-serve-config.ts';
import { createConfigFileMismatchError, namesGraphConfig, recordConfigSpelling } from './resolve-eco-config-path.ts';
import {
	assertServerGraphDirectories,
	peekPreparedServerGraphApp,
	serverGraphAt,
	serverGraphBundleDir,
	type ServerGraph,
	type ServerGraphLocation,
} from '../deployment/server-graph.ts';
import { ProductionBundle } from '../deployment/production-bundle.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';

/**
 * The `loadEcoPagesConfig()` of an app that runs from the emitted server graph at `location`.
 *
 * @remarks
 * Not for app code: the graph build binds every `loadEcoPagesConfig` its modules import to this function and their
 * own graph (`createServerGraphBindingPlugin`). When `ecopages build`, `preview` or `dev` prepared the app for this
 * graph in the same process, it returns that app, so an entry that loads its config and passes it to
 * `createApp({ appConfig })` sets nothing up a second time; there, `directories` must name the folders the config file
 * sets ({@link assertServerGraphDirectories}). Otherwise, as under `ecopages start` or in a host outside the CLI, it
 * returns the serve config the build recorded ({@link loadServeConfig}). A `configFile` must name the config the
 * graph was built from.
 *
 * @throws When `configFile` names another config, or `directories` move an output folder.
 */
export async function loadServeConfigFromServerGraph(
	location: ServerGraphLocation,
	options: LoadEcoPagesConfigOptions = {},
): Promise<EcoPagesAppConfig> {
	const graph = serverGraphAt(location);
	if (options.configFile && !namesGraphConfig(options.configFile, graph)) {
		throw createConfigFileMismatchError(options.configFile, graph.cwd, graph.sourceConfig);
	}
	const prepared = peekPreparedServerGraphApp(graph.dir)?.appConfig;
	if (!prepared) return await loadServeConfig(graph, options);
	if (options.configFile) recordConfigSpelling(prepared, options.configFile, graph);
	if (options.directories) {
		assertServerGraphDirectories(
			'loadEcoPagesConfig({ directories })',
			prepared,
			{ rootDir: prepared.rootDir, ...options.directories },
			graph.sourceConfig,
		);
	}
	return prepared;
}

/**
 * Loads the serve config the build of `graph` recorded in its `eco.serve.mjs`: serve Integrations, the serve fields of
 * the config, and no Processor or loader. It never imports the config the app was built from.
 *
 * @remarks
 * The file is the one the deploy manifest names, checked to lie in the bundle before it is imported. `directories`
 * replaces the recorded `workDir`; its `distDir` must be the bundle the graph runs from.
 *
 * @throws When the bundle has no deploy manifest, the manifest names no serve config, or `directories.distDir` names
 * another output than the bundle.
 */
export async function loadServeConfig(
	graph: ServerGraph,
	options: Pick<LoadEcoPagesConfigOptions, 'directories' | 'globalScriptResolution'> = {},
): Promise<EcoPagesAppConfig> {
	const file = new ProductionBundle(serverGraphBundleDir(graph)).serveConfig();
	const exported = ((await import(/* @vite-ignore */ path.toFileUrl(file).href)) as { default?: unknown }).default;
	if (typeof exported !== 'function') {
		throw new Error(`${file} does not export createServeConfig(). Run \`ecopages build\` again.`);
	}
	const serveConfig = exported() as ServeConfig;
	const { directories } = options;
	const appConfig = finalizeServeConfig(
		directories ? { ...serveConfig, data: { ...serveConfig.data, workDir: directories.workDir } } : serveConfig,
		{ serverGraph: graph, globalScriptResolution: options.globalScriptResolution },
	);
	if (directories) assertBundleDistDir(appConfig, directories.distDir, graph);
	requireAppRuntime(appConfig).serverGraph = graph;
	return appConfig;
}

/**
 * Fails when `loadEcoPagesConfig({ directories })` names another output directory than the bundle of the graph a start
 * runs: the bundle owns its layout, so the app serves the output it was built into.
 */
function assertBundleDistDir(appConfig: EcoPagesAppConfig, distDir: string, graph: ServerGraph): void {
	const bundle = serverGraphBundleDir(graph);
	const requested = path.resolve(appConfig.rootDir, distDir);
	if (requested === bundle) return;
	throw new Error(
		`loadEcoPagesConfig({ directories }) sets distDir to ${requested}, but the server graph in ${graph.dir} runs from its own build output ${bundle}. A start serves the output the graph was built into: pass that folder, or no distDir.`,
	);
}
