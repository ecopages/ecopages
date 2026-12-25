import { loadServeConfig } from '../config/load-serve-config.ts';
import type { EcoPagesUserConfig } from '../config/user-config-types.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { parseCliArgs } from '../utils/parse-cli-args.ts';
import {
	assertServerGraphDirectories,
	peekPreparedServerGraphApp,
	serverGraphAt,
	takePreparedServerGraphApp,
	type ServerGraph,
	type ServerGraphLocation,
} from '../deployment/server-graph.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import {
	createConfigFileMismatchError,
	createInlineConfigUnderCliError,
	namesConfigFile,
	namesGraphConfig,
	recordConfigSpelling,
	resolveEcoConfigPath,
} from '../config/resolve-eco-config-path.ts';
import { isEcopagesEnvEnabled } from '../environment.ts';
import { path } from '@ecopages/file-system/path';
import { createNodeApp, type EcopagesApp } from './node/create-app.ts';
import type { CacheStore } from '../types/cache-types.ts';

type EcopagesAppConfigSource =
	| {
			appConfig: EcoPagesAppConfig;
			userConfig?: never;
			configFile?: never;
	  }
	| {
			appConfig?: never;
			userConfig: EcoPagesUserConfig;
			configFile?: never;
	  }
	| {
			appConfig?: never;
			userConfig?: never;
			configFile?: string;
	  };

export type EcopagesAppOptions = EcopagesAppConfigSource & {
	/**
	 * Listen options for the Node HTTP host. Only `port` and `hostname` are read.
	 */
	serverOptions?: Record<string, unknown>;
	/**
	 * Runtime objects of the page cache. Its settings (`defaultStrategy`, `enabled`, `maxEntries`) stay in the config.
	 *
	 * @remarks
	 * `store` replaces the built-in memory store, for example with one backed by Redis. It is an object the app
	 * creates when it starts, so it is passed here, in `app.ts`, and not in the config, which the build reads.
	 */
	cache?: { store?: CacheStore };
	/**
	 * Whether the server stops in order on SIGTERM and SIGINT, then ends the process. `true` by default.
	 *
	 * @remarks
	 * It holds for the server of a build, under `ecopages start` or on its own, also when another program imports it.
	 * Other listeners of these signals still run, but the process does not wait for them, so put the app's own work into
	 * `app.onStop()`. With `false` the app handles the signals itself and calls `app.stop(false)`.
	 */
	stopSignals?: boolean;
};

/**
 * Applies the rules of a process the ecopages CLI launched: the config is the file the CLI resolves.
 *
 * @remarks
 * A running server graph checks the same rules against the config it was built from, comparing paths as written
 * ({@link namesGraphConfig}), so `ecopages dev` fails where `ecopages build` would: an inline `userConfig`, or a
 * `configFile` naming another file, would be ignored there.
 * Programmatic hosts that call `createApp()` outside the CLI keep both options.
 */
export function assertCliConfigChoice(options: EcopagesAppOptions, graph: ServerGraph | undefined): void {
	const underCli = graph !== undefined || isEcopagesEnvEnabled('ECOPAGES_CLI');
	if (!underCli) return;
	const cliConfig = graph ? graph.sourceConfig : resolveEcoConfigPath({ required: false });
	if (options.userConfig) throw createInlineConfigUnderCliError(cliConfig);
	const { configFile } = options;
	if (!configFile) return;
	const named = graph ? namesGraphConfig(configFile, graph) : namesConfigFile(configFile, path.cwd(), cliConfig);
	if (!named) throw createConfigFileMismatchError(configFile, graph?.cwd ?? path.cwd(), cliConfig);
}

/**
 * The `createApp()` of an app that runs from the emitted server graph at `location`.
 *
 * @remarks
 * Not for app code: the graph build binds every `createApp` its modules import to this function and their own graph
 * (`createServerGraphBindingPlugin`), so the app loads the serve config the graph's `eco.serve.mjs` recorded
 * ({@link loadServeConfig}), never the config the app was built from, and records the graph on its runtime, where the
 * build and the server read it. When the `ecopages` CLI prepared the app for this graph in the
 * same process (`prepareServerGraphEntry`), the app is that one, with the host the CLI registered: its config was
 * loaded and its Processors set up once, and the host brings the build or dev. Without a prepared app, as at a
 * production start, the app has no host, no Processor and no loader, and only serves. An `appConfig` passed under `ecopages build` must build into
 * the folders the config file sets ({@link assertServerGraphDirectories}). Under `ecopages dev` the app must be the
 * prepared one, which holds the dev server graph: an `appConfig` passed then fails unless it is that config.
 */
export async function createAppFromServerGraph(
	location: ServerGraphLocation,
	options: EcopagesAppOptions = {},
): Promise<EcopagesApp> {
	const ownGraph = serverGraphAt(location);
	const prepared = peekPreparedServerGraphApp(ownGraph.dir);
	if (!options.appConfig) {
		assertCliConfigChoice(options, ownGraph);
		if (prepared && options.configFile) recordConfigSpelling(prepared.appConfig, options.configFile, ownGraph);
	}
	if (prepared && options.appConfig && options.appConfig !== prepared.appConfig) {
		assertServerGraphDirectories(
			'createApp({ appConfig })',
			prepared.appConfig,
			options.appConfig,
			ownGraph.sourceConfig,
		);
		assertDevServerGraphKept(prepared.appConfig);
	}
	const appConfig = options.appConfig ?? prepared?.appConfig ?? (await loadServeConfig(ownGraph));
	const cliArgs = parseCliArgs();
	assertDevelopmentRuntime(appConfig, cliArgs.dev);
	requireAppRuntime(appConfig).serverGraph ??= ownGraph;
	const app = createNodeApp({
		appConfig,
		serverOptions: options.serverOptions,
		cliArgs,
		serverBundleDir: ownGraph.dir,
		host: prepared?.host,
		cacheStore: options.cache?.store,
		stopSignals: options.stopSignals,
	});
	if (prepared) takePreparedServerGraphApp(ownGraph.dir);
	return app;
}

export function assertDevelopmentRuntime(appConfig: EcoPagesAppConfig, dev: boolean): void {
	if (dev && !requireAppRuntime(appConfig).devServerGraph) {
		throw new Error(
			'Development runs from the dev server graph, which builds the server modules: run ecopages dev.',
		);
	}
}

/**
 * Fails when `createApp({ appConfig })` passes a config other than the one `ecopages dev` prepared: the dev server
 * graph that loads the app's modules is held by the prepared config's runtime, so the app would load none.
 */
function assertDevServerGraphKept(prepared: EcoPagesAppConfig): void {
	if (!requireAppRuntime(prepared).devServerGraph) return;
	throw new Error(
		'createApp({ appConfig }) under ecopages dev must not pass a config of its own: ecopages dev loads eco.config.ts and builds the dev server graph for that config before app.ts runs. Call createApp() without appConfig, and set options in eco.config.ts.',
	);
}
