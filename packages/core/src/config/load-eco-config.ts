import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { finalizeEcoPagesConfig } from './assembly/finalize-config.ts';
import { resolveEcoConfigPath, resolveEcoConfigPathFromServerBundle } from './resolve-eco-config-path.ts';
import {
	assertServerGraphDirectories,
	peekPreparedServerGraphApp,
	serverGraphAt,
	serverGraphBundleDir,
	type ServerGraph,
	type ServerGraphLocation,
} from '../deployment/server-graph.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import type {
	EcoPagesUserConfig,
	EcoPagesUserConfigFactory,
	LoadEcoPagesConfigOptions,
	LoadedEcoPagesUserConfig,
} from './user-config-types.ts';

type EcoPagesConfigModuleExport = EcoPagesUserConfig | EcoPagesUserConfigFactory;

const moduleLoadCache = new Map<string, Promise<EcoPagesConfigModuleExport>>();

function resolveLoaderCwd(cwd?: string): string {
	return path.resolve(cwd ?? path.cwd());
}

async function importEcoConfigModule(configFilePath: string): Promise<unknown> {
	const moduleUrl = path.toFileUrl(configFilePath).href;
	const configModule = await import(/* @vite-ignore */ moduleUrl);
	return configModule.default ?? configModule;
}

function loadConfigModule(configFilePath: string): Promise<EcoPagesConfigModuleExport> {
	const cached = moduleLoadCache.get(configFilePath);
	if (cached) {
		return cached;
	}

	const loadPromise = (async (): Promise<EcoPagesConfigModuleExport> => {
		const exported = await importEcoConfigModule(configFilePath);
		if (!exported || (typeof exported !== 'object' && typeof exported !== 'function')) {
			throw new Error(
				`Ecopages config at ${configFilePath} must default-export an object or a config factory from defineConfig(...).`,
			);
		}

		return exported as EcoPagesConfigModuleExport;
	})();

	moduleLoadCache.set(configFilePath, loadPromise);

	return loadPromise.catch((error) => {
		moduleLoadCache.delete(configFilePath);
		throw error;
	});
}

function materializeUserConfig(exported: EcoPagesConfigModuleExport, configFilePath: string): EcoPagesUserConfig {
	const userConfig = typeof exported === 'function' ? exported() : exported;
	if (!userConfig || typeof userConfig !== 'object' || Array.isArray(userConfig)) {
		throw new Error(
			`Ecopages config at ${configFilePath} must export a factory that returns a defineConfig(...) object.`,
		);
	}
	if (typeof Reflect.get(userConfig, 'then') === 'function') {
		throw new Error(`Ecopages config factory at ${configFilePath} must return its config synchronously.`);
	}
	if (
		userConfig.rootDir !== undefined &&
		(typeof userConfig.rootDir !== 'string' || userConfig.rootDir.length === 0)
	) {
		throw new Error(`Ecopages config at ${configFilePath} must set rootDir to a non-empty string when provided.`);
	}

	return userConfig;
}

/**
 * Loads the user-owned config object from the resolved config module.
 */
export async function loadEcoPagesUserConfig(
	options: LoadEcoPagesConfigOptions = {},
): Promise<LoadedEcoPagesUserConfig> {
	const cwd = resolveLoaderCwd(options.cwd);
	const configFilePath = resolveEcoConfigPath({ ...options, cwd });
	const exported = await loadConfigModule(configFilePath);
	return {
		config: materializeUserConfig(exported, configFilePath),
		configFilePath,
	};
}

/**
 * Loads and finalizes the Ecopages config for the current project.
 *
 * @remarks
 * Imports the config module once per resolved path, then finalizes a fresh app config and runtime
 * for every call. The module cache preserves the user's config-module identity; the finalized app
 * state belongs to each caller.
 */
export async function loadEcoPagesConfig(options: LoadEcoPagesConfigOptions = {}): Promise<EcoPagesAppConfig> {
	return await loadEcoPagesConfigWithBundleDir(options, undefined);
}

/** Loads the config of an app that runs from the emitted server graph `graph`: the graph's own `eco.config.mjs`. */
export async function loadEcoPagesConfigFromServerBundle(
	options: LoadEcoPagesConfigOptions,
	graph: ServerGraph,
): Promise<EcoPagesAppConfig> {
	return await loadEcoPagesConfigWithBundleDir(options, graph);
}

/**
 * The `loadEcoPagesConfig()` of an app that runs from the emitted server graph at `location`.
 *
 * @remarks
 * Not for app code: the graph build binds every `loadEcoPagesConfig` its modules import to this function and their
 * own graph (`createServerGraphBindingPlugin`). It loads the graph's `eco.config.mjs` and records the graph on the
 * app's runtime. When `ecopages build` prepared the app for this graph in the same process, it returns that app, so
 * an entry that loads its config and passes it to `createApp({ appConfig })` sets no Processor up a second time.
 * There, `directories` must name the folders the config file sets, since the graph was emitted into them before the
 * entry ran, and other ones fail ({@link assertServerGraphDirectories}). Without a prepared app, as under
 * `ecopages start` or in a host outside the CLI, it loads the graph's `eco.config.mjs` with those directories.
 */
export async function loadEcoPagesConfigFromServerGraph(
	location: ServerGraphLocation,
	options: LoadEcoPagesConfigOptions = {},
): Promise<EcoPagesAppConfig> {
	const ownGraph = serverGraphAt(location);
	const cwd = resolveLoaderCwd(options.cwd);
	const prepared = peekPreparedServerGraphApp(ownGraph.dir)?.appConfig;
	if (prepared) {
		if (options.directories) {
			assertServerGraphDirectories(
				'loadEcoPagesConfig({ directories })',
				prepared,
				{ rootDir: prepared.rootDir, ...options.directories },
				ownGraph.sourceConfig,
			);
		}
		resolveEcoConfigPathFromServerBundle({ ...options, cwd }, ownGraph);
		return prepared;
	}
	const appConfig = await loadEcoPagesConfigWithBundleDir(options, ownGraph);
	requireAppRuntime(appConfig).serverGraph = ownGraph;
	return appConfig;
}

async function loadEcoPagesConfigWithBundleDir(
	options: LoadEcoPagesConfigOptions,
	graph: ServerGraph | undefined,
): Promise<EcoPagesAppConfig> {
	const cwd = resolveLoaderCwd(options.cwd);
	const configFilePath = graph
		? resolveEcoConfigPathFromServerBundle({ ...options, cwd }, graph)
		: resolveEcoConfigPath({ ...options, cwd });
	const exported = await loadConfigModule(configFilePath);
	const userConfig = materializeUserConfig(exported, configFilePath);
	const appConfig = await finalizeEcoPagesConfig(
		options.directories ? { ...userConfig, ...options.directories } : userConfig,
		{
			configFilePath,
			cwd,
			globalScriptResolution: options.globalScriptResolution,
			source: options.source,
			serverGraph: graph,
		},
	);
	if (graph && options.directories) assertBundleDistDir(appConfig, options.directories.distDir, graph);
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
