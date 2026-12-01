import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { loadEcoPagesConfig, loadEcoPagesConfigFromServerBundle } from '../config/load-eco-config.ts';
import type { EcoPagesUserConfig } from '../config/user-config-types.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { parseCliArgs } from '../utils/parse-cli-args.ts';
import type { ServerGraph } from '../deployment/server-graph.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import {
	createConfigFileMismatchError,
	createInlineConfigUnderCliError,
	namesConfigFile,
	resolveEcoConfigPath,
} from '../config/resolve-eco-config-path.ts';
import { isEcopagesEnvEnabled } from '../env.ts';
import { path } from '@ecopages/file-system/path';
import { createNodeApp } from './node/create-app.ts';
import type { EcopagesApp } from './node/create-app.ts';

export { EcopagesApp } from './node/create-app.ts';
export type { AppStartInfo, OnAppStartCallback } from './node/create-app.ts';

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
};

/**
 * Applies the rules of a process the ecopages CLI launched: the config is the file the CLI resolves.
 *
 * @remarks
 * A running server graph checks the same rules against the config it was built from, so `ecopages dev` fails where
 * `ecopages build` would: an inline `userConfig`, or a `configFile` naming another file, would be ignored there.
 * Programmatic hosts that call `createApp()` outside the CLI keep both options.
 */
function assertCliConfigChoice(options: EcopagesAppOptions, graph: ServerGraph | undefined): void {
	const underCli = graph !== undefined || isEcopagesEnvEnabled('ECOPAGES_CLI');
	if (!underCli) return;
	const cliConfig = graph ? graph.sourceConfig : resolveEcoConfigPath({ required: false });
	if (options.userConfig) throw createInlineConfigUnderCliError(cliConfig);
	if (!graph && options.configFile && !namesConfigFile(options.configFile, path.cwd(), cliConfig)) {
		throw createConfigFileMismatchError(options.configFile, path.cwd(), cliConfig);
	}
}

async function resolveAppConfig(
	options: EcopagesAppOptions,
	graph: ServerGraph | undefined,
): Promise<EcoPagesAppConfig> {
	if (options.appConfig) {
		return options.appConfig;
	}

	assertCliConfigChoice(options, graph);

	if (options.userConfig) {
		return await finalizeEcoPagesConfig(options.userConfig);
	}

	return graph
		? await loadEcoPagesConfigFromServerBundle({ configFile: options.configFile }, graph)
		: await loadEcoPagesConfig({ configFile: options.configFile });
}

/**
 * Creates and initializes an EcoPages application instance.
 *
 * @remarks
 * Command-line options are read once while creating the app and stay fixed for its lifetime.
 * In standard applications, `createApp()` resolves `eco.config.ts` from the project root (or
 * through `ECOPAGES_CONFIG_FILE` or the explicit `configFile` option).
 *
 * @example Default usage in `app.ts`
 * ```typescript
 * import { createApp } from '@ecopages/core/create-app';
 *
 * const app = await createApp();
 * app.get('/api/health', (context) => context.response.json({ status: 'ok' }));
 * await app.start();
 * ```
 *
 * @example With a custom config file path
 * ```typescript
 * const app = await createApp({ configFile: 'eco.custom.config.ts' });
 * ```
 *
 * @example In tests or a host outside the ecopages CLI, with inline user config (the CLI builds from the config
 * file, so `userConfig` fails under every `ecopages` command)
 * ```typescript
 * const app = await createApp({
 *   userConfig: {
 *     rootDir: import.meta.dirname,
 *     integrations: [ecopagesJsxPlugin()],
 *   },
 * });
 * ```
 */
export async function createApp(options: EcopagesAppOptions = {}): Promise<EcopagesApp> {
	const appConfig = await resolveAppConfig(options, undefined);
	return createNodeApp({ appConfig, serverOptions: options.serverOptions, cliArgs: parseCliArgs() });
}

/**
 * The `createApp()` of an app that runs from the emitted server graph `graph`.
 *
 * @remarks
 * Not for app code: the graph build binds every `createApp` its modules import to this function and their own graph
 * (`createServerGraphBindingPlugin`), so the app loads the graph's `eco.config.mjs` and records the graph on its
 * runtime, where the build and the server read it.
 */
export async function createAppFromServerGraph(
	graph: ServerGraph,
	options: EcopagesAppOptions = {},
): Promise<EcopagesApp> {
	const ownGraph: ServerGraph = {
		dir: path.fromNative(graph.dir).replace(/\/$/u, ''),
		buildId: graph.buildId,
		sourceConfig: graph.sourceConfig && path.fromNative(graph.sourceConfig),
	};
	const appConfig = await resolveAppConfig(options, ownGraph);
	requireAppRuntime(appConfig).serverGraph = ownGraph;
	return createNodeApp({
		appConfig,
		serverOptions: options.serverOptions,
		cliArgs: parseCliArgs(),
		serverBundleDir: ownGraph.dir,
	});
}
