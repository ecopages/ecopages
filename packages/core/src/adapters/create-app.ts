import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { loadEcoPagesConfig, loadEcoPagesConfigFromServerBundle } from '../config/load-eco-config.ts';
import type { EcoPagesUserConfig } from '../config/user-config-types.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { parseCliArgs, parseDevServerCliArgs } from '../utils/parse-cli-args.ts';
import {
	assertServerGraphDirectories,
	serverGraphAt,
	recordServerGraphApp,
	takePreparedServerGraphApp,
	type ServerGraph,
	type ServerGraphLocation,
} from '../deployment/server-graph.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { getServerBundleOutputPaths } from '../build/server-bundle-deploy-manifest.ts';
import { loadProductionServerModules } from '../build/server/server-modules-manifest.ts';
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
 * Command-line options are read once while creating the app and stay fixed for its lifetime.
 * In standard applications, `createApp()` resolves `eco.config.ts` from the project root (or
 * through `ECOPAGES_CONFIG_FILE` or the explicit `configFile` option).
 *
 * Under every `ecopages` command `app.ts` runs from its server graph, whose build binds this call to
 * {@link createAppFromServerGraph}, so this function itself runs only from source. There it fails in development,
 * which runs from the dev server graph (`ecopages dev`, or `startDevServer()`), and in production unless
 * the server modules `ecopages build` emits are in `dist/server`: production never compiles a module on request.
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
 * @example In a test whose app's server modules were emitted, with inline user config (the CLI builds from the
 * config file, so `userConfig` fails under every `ecopages` command)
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
	if (cliArgs.dev && !requireAppRuntime(appConfig).devServerGraph) {
		throw new Error(
			'Development runs from the dev server graph, which builds the server modules: run ecopages dev, or start the dev server in your own process with startDevServer() from @ecopages/core/dev-server.',
		);
	}
	if (!cliArgs.dev && !loadProductionServerModules(appConfig)) {
		const serverOutdir = path.relative(appConfig.rootDir, getServerBundleOutputPaths(appConfig).serverOutdir);
		throw new Error(
			`Production runs from the server graph ecopages build emits, and ${serverOutdir} holds none: run ecopages build, then ecopages start or ecopages preview.`,
		);
	}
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
 * The same holds for the dev server graph `ecopages dev` or `startDevServer()` prepared, and that app runs in
 * development whatever the command line says; `startDevServer()` takes the app it creates.
 */
export async function createAppFromServerGraph(
	location: ServerGraphLocation,
	options: EcopagesAppOptions = {},
): Promise<EcopagesApp> {
	const ownGraph = serverGraphAt(location);
	const prepared = takePreparedServerGraphApp(ownGraph.dir);
	if (prepared && !options.appConfig) assertCliConfigChoice(options, ownGraph);
	if (prepared && options.appConfig && options.appConfig !== prepared) {
		assertServerGraphDirectories('createApp({ appConfig })', prepared, options.appConfig, ownGraph.sourceConfig);
	}
	const appConfig = options.appConfig ?? prepared ?? (await resolveAppConfig(options, ownGraph));
	const runtime = requireAppRuntime(appConfig);
	runtime.serverGraph ??= ownGraph;
	const app = createNodeApp({
		appConfig,
		serverOptions: options.serverOptions,
		cliArgs: runtime.devServerGraph ? parseDevServerCliArgs() : parseCliArgs(),
		serverBundleDir: ownGraph.dir,
	});
	if (prepared) recordServerGraphApp(ownGraph.dir, app);
	return app;
}
