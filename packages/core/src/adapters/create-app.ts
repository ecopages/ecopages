import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { loadEcoPagesConfig, loadEcoPagesConfigFromServerBundle } from '../config/load-eco-config.ts';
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
	EMITTED_ECO_CONFIG_FILENAME,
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
 * A running server graph checks the same rules against the config it was built from, which its own `eco.config.mjs`
 * also names, so `ecopages dev` fails where `ecopages build` would: an inline `userConfig`, or a `configFile` naming
 * another file, would be ignored there.
 * Programmatic hosts that call `createApp()` outside the CLI keep both options.
 */
function assertCliConfigChoice(options: EcopagesAppOptions, graph: ServerGraph | undefined): void {
	const underCli = graph !== undefined || isEcopagesEnvEnabled('ECOPAGES_CLI');
	if (!underCli) return;
	const cliConfig = graph ? graph.sourceConfig : resolveEcoConfigPath({ required: false });
	if (options.userConfig) throw createInlineConfigUnderCliError(cliConfig);
	const { configFile } = options;
	if (!configFile || (graph && !graph.sourceConfig)) return;
	const accepted = [cliConfig, graph && path.join(graph.dir, EMITTED_ECO_CONFIG_FILENAME)];
	if (!accepted.some((config) => namesConfigFile(configFile, path.cwd(), config))) {
		throw createConfigFileMismatchError(configFile, path.cwd(), cliConfig);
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
 * Ecopages reads its command-line options once while creating the app and ignores unknown options.
 * In standard applications, `createApp()` resolves `eco.config.ts` from the project root (or
 * through `ECOPAGES_CONFIG_FILE` or the explicit `configFile` option).
 *
 * `ecopages dev`, `build`, `start` and a preview that builds run `app.ts` from a server graph, which binds this call
 * to {@link createAppFromServerGraph}. `ecopages preview --serve-only` runs `app.ts` from source, and `ecopages types`
 * runs the source entry that writes types. Development requires the dev server graph built by `ecopages dev`.
 * In production, inline handlers answer at once. A route that loads a Page or a handler module uses the server
 * modules `ecopages build` emits into `dist/server`.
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
	const cliArgs = parseCliArgs();
	const appConfig = await resolveAppConfig(options, undefined);
	assertDevelopmentRuntime(appConfig, cliArgs.dev);
	return createNodeApp({ appConfig, serverOptions: options.serverOptions, cliArgs });
}

/**
 * The `createApp()` of an app that runs from the emitted server graph at `location`.
 *
 * @remarks
 * Not for app code: the graph build binds every `createApp` its modules import to this function and their own graph
 * (`createServerGraphBindingPlugin`), so the app loads the graph's `eco.config.mjs` and records the graph on its
 * runtime, where the build and the server read it. When `ecopages build` prepared the app for this graph in the same
 * process (`prepareServerGraphEntry`), the app is that one: its config was loaded and its Processors set up once. An
 * `appConfig` passed then must build into the folders the config file sets ({@link assertServerGraphDirectories}).
 * Under `ecopages dev` the app must be the prepared one, which holds the dev server graph: an `appConfig` passed
 * then fails unless it is that config.
 */
export async function createAppFromServerGraph(
	location: ServerGraphLocation,
	options: EcopagesAppOptions = {},
): Promise<EcopagesApp> {
	const ownGraph = serverGraphAt(location);
	const prepared = peekPreparedServerGraphApp(ownGraph.dir);
	if (prepared && !options.appConfig) assertCliConfigChoice(options, ownGraph);
	if (prepared && options.appConfig && options.appConfig !== prepared) {
		assertServerGraphDirectories('createApp({ appConfig })', prepared, options.appConfig, ownGraph.sourceConfig);
		assertDevServerGraphKept(prepared);
	}
	const appConfig = options.appConfig ?? prepared ?? (await resolveAppConfig(options, ownGraph));
	const cliArgs = parseCliArgs();
	assertDevelopmentRuntime(appConfig, cliArgs.dev);
	requireAppRuntime(appConfig).serverGraph ??= ownGraph;
	const app = createNodeApp({
		appConfig,
		serverOptions: options.serverOptions,
		cliArgs,
		serverBundleDir: ownGraph.dir,
	});
	if (prepared) takePreparedServerGraphApp(ownGraph.dir);
	return app;
}

function assertDevelopmentRuntime(appConfig: EcoPagesAppConfig, dev: boolean): void {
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
