import { path } from '@ecopages/file-system/path';
import { parseEnv } from 'node:util';
import { fileSystem } from '@ecopages/file-system';
import {
	resolveEcoConfigPath,
	resolveProductionEmittedConfig,
	resolveProductionServerEntry,
	resolveProductionDistDir,
	assertProductionConfigIdentity,
	assertProductionPlatform,
	ECOPAGES_DEV_WATCH_ENV,
	ECOPAGES_MODE_ENV,
	getDevEnvFileNames,
	getEcopagesEnv,
	isEcopagesEnvEnabled,
} from '@ecopages/core/cli';

const nodeRequirePreload = import.meta.resolve('./node-require-preload.js');
const tsxLoader = import.meta.resolve('tsx/esm');
const viewReferencePreload = import.meta.resolve('./view-reference-preload.js');
const viewReferencePreloadPath = path.fromFileUrl(viewReferencePreload);
const serverGraphPreload = import.meta.resolve('./server-graph-preload.js');

/** Names the placeholder entry `server-graph-preload.js` replaces with the graph's `app.mjs`. */
export const SERVER_GRAPH_ENTRY_ENV = 'ECOPAGES_SERVER_GRAPH_ENTRY';

function getEnvFilePaths(nodeEnv) {
	return getDevEnvFileNames(nodeEnv).filter((envFile) => fileSystem.exists(envFile));
}

export function buildEnvOverrides(options) {
	const env = options.nodeEnv ? { NODE_ENV: options.nodeEnv } : {};
	if (options.mode) env[ECOPAGES_MODE_ENV] = options.mode;
	if (options.port) env.ECOPAGES_PORT = String(options.port);
	if (options.hostname) env.ECOPAGES_HOSTNAME = options.hostname;
	if (options.baseUrl) env.ECOPAGES_BASE_URL = options.baseUrl;
	if (options.debug) env.ECOPAGES_LOGGER_DEBUG = 'true';
	if (options.entryFile) env.ECOPAGES_ENTRY_FILE = options.entryFile;
	if (options.configFile) {
		env.ECOPAGES_CONFIG_FILE = path.isAbsolute(options.configFile)
			? options.configFile
			: path.resolve(path.cwd(), options.configFile);
	}
	if (options.watch) {
		env[ECOPAGES_DEV_WATCH_ENV] = '1';
	}
	return env;
}

export function resolveEcoConfigFilePath(options = {}, cwd = path.cwd(), resolverOptions = {}) {
	return resolveEcoConfigPath({
		configFile: options.configFile,
		cwd,
		required: false,
		preferEmitted: resolverOptions.preferEmitted,
		distDir: resolverOptions.distDir,
	});
}

/**
 * The environment of a process the CLI launches: `.env` files, the parent's environment and the flag overrides, plus
 * `ECOPAGES_CLI`, which tells `createApp()` that the config is the file the CLI resolves.
 */
export function buildLaunchEnv(options) {
	const envOverrides = buildEnvOverrides(options);
	const envFileValues = getEnvFilePaths(options.nodeEnv).reduce((env, envFile) => {
		return { ...env, ...parseEnv(fileSystem.readFileSync(envFile)) };
	}, {});

	return {
		envOverrides,
		env: { ...envFileValues, ...process.env, ...envOverrides, ECOPAGES_CLI: 'true' },
	};
}

/**
 * Whether `ecopages preview` only serves an existing build: `--serve-only`, or `ECOPAGES_PREVIEW_SERVE_ONLY` in the
 * environment the app process would get, `.env` files included.
 *
 * @remarks
 * The app reads the same flag and variable (`resolveEntryCommand`), so the CLI must decide the same way before it
 * prepares and builds anything.
 * @param {string[]} args - Arguments for the app entry.
 * @param {object} options - CLI options.
 * @returns {boolean}
 */
export function isPreviewServeOnly(args, options) {
	return (
		args.includes('--serve-only') ||
		isEcopagesEnvEnabled('ECOPAGES_PREVIEW_SERVE_ONLY', buildLaunchEnv(options ?? {}).env)
	);
}

/**
 * Picks the runtime for the app process.
 *
 * @remarks
 * Bun runs the app when the command was launched through Bun (`bun dev`,
 * `bun run dev`, `bunx ecopages`), when the CLI itself runs on Bun, or with
 * `--runtime bun`. Every other launcher gets Node. The user-agent check is
 * needed because Bun honours the CLI's `node` shebang, so the CLI process is
 * Node even when Bun launched it.
 */
export function detectRuntime(options = {}) {
	if (options.runtime === 'bun' || options.runtime === 'node') {
		return options.runtime;
	}

	const userAgent = process.env.npm_config_user_agent || '';

	if (userAgent.startsWith('bun/') || process.versions.bun) {
		return 'bun';
	}

	return 'node';
}

function usesProductionBundle(launchMode) {
	return launchMode === 'start';
}

/** The commands {@link createLaunchPlan} launches; `build`, `dev` and `preview` launch from the server graph. */
const LAUNCH_PLAN_MODES = new Set(['preview', 'start', 'types']);

/**
 * Builds the command and environment needed to launch the app.
 *
 * An explicit `--config` or `ECOPAGES_CONFIG_FILE` reaches a `start` app unchanged and need not exist: the graph
 * accepts the source config it was built from, or its own `eco.config.mjs`, and fails naming both on any other.
 * Without one, `ECOPAGES_CONFIG_FILE` is pinned to the emitted config.
 *
 * In `start` mode, the server bundle of one build output directory is used
 * directly: `options.distDir` names it, otherwise the only directory below the
 * working directory that holds `server/manifest.json`. A missing or ambiguous
 * bundle throws an error that says how to fix it. The entry it spawns and the
 * emitted config it pins are the ones the bundle's manifest names, each checked
 * to lie in the bundle before anything runs (`ProductionBundle`, which the
 * graph's config loader and the completeness check share). A standalone build whose
 * native packages target another platform fails here, before the runtime loads one.
 * Bun runs the entry with `--no-install`, so a package missing from the build fails
 * instead of being installed from the registry at another version.
 *
 * `preview --serve-only` and `types` run the source entry file through tsx on Node, or as `bun run`, with the same
 * forwarded arguments. `build`, `dev` and `preview` launch from the server graph ({@link createServerGraphLaunchPlan});
 * asking this function for `build` or `dev` throws.
 *
 * @param {string[]} args - Arguments forwarded to the entry file.
 * @param {object} options - CLI options (nodeEnv, runtime, port, etc.).
 * @param {string} entryFile - Path to the entry file (default: `app.ts`).
 * @param {'preview' | 'start' | 'types'} [launchMode] - The CLI command mode, `start` by default.
 * @returns {{ runtime: string, command: string, commandArgs: string[], envOverrides: object, env: object }}
 * @throws {Error} When `launchMode` is `start` and no single bundle can be selected, or names another command.
 */

export async function createLaunchPlan(args, options, entryFile, launchMode = 'start') {
	if (!LAUNCH_PLAN_MODES.has(launchMode)) {
		throw new Error(`ecopages ${launchMode} launches from the server graph: use createServerGraphLaunchPlan.`);
	}
	const resolvedOptions = options ?? {};
	const resolvedEntryFile = entryFile ?? 'app.ts';
	const { envOverrides, env } = buildLaunchEnv(resolvedOptions);
	envOverrides.ECOPAGES_ENTRY_FILE = resolvedEntryFile;
	env.ECOPAGES_ENTRY_FILE = resolvedEntryFile;
	const runtime = detectRuntime(resolvedOptions);
	const shouldUseBundle = usesProductionBundle(launchMode);
	const distDir = shouldUseBundle
		? await resolveProductionDistDir({ cwd: path.cwd(), distDir: resolvedOptions.distDir })
		: undefined;
	if (shouldUseBundle) {
		const distServerApp = resolveProductionServerEntry(path.cwd(), distDir);
		if (!distServerApp) {
			throw new Error(
				`Production server entry not found in ${path.relative(path.cwd(), distDir) || '.'}. Run \`ecopages build\` again.`,
			);
		}
		const emittedConfig = resolveProductionEmittedConfig(path.cwd(), distDir);
		const explicitConfig = resolvedOptions.configFile || getEcopagesEnv('ECOPAGES_CONFIG_FILE');
		const runtimeConfigFile =
			emittedConfig ??
			(explicitConfig
				? path.resolve(path.cwd(), explicitConfig)
				: resolveEcoConfigFilePath(resolvedOptions, path.cwd(), { distDir }));
		assertProductionConfigIdentity(path.cwd(), runtimeConfigFile, {
			distDir,
		});
		assertProductionPlatform(path.cwd(), distDir);
		if (!explicitConfig && runtimeConfigFile) {
			envOverrides.ECOPAGES_CONFIG_FILE = runtimeConfigFile;
			env.ECOPAGES_CONFIG_FILE = runtimeConfigFile;
		}
		if (runtime === 'node') {
			return {
				runtime,
				command: process.execPath,
				commandArgs: [distServerApp, ...args],
				envOverrides,
				env,
			};
		}

		return {
			runtime,
			command: 'bun',
			commandArgs: ['run', '--no-install', distServerApp, ...args],
			envOverrides,
			env,
		};
	}

	return createSourceLaunchPlan(runtime, resolvedEntryFile, args, envOverrides, env);
}

/**
 * Runs the entry from source: tsx and the preloads on Node, the view reference preload on Bun.
 *
 * @remarks
 * `node-require-preload.js` defines a global `require` for source modules, `view-reference-preload.js` turns the
 * entry's imports of views into View References.
 */
function createSourceLaunchPlan(runtime, entryFile, args, envOverrides, env) {
	if (runtime === 'node') {
		const commandArgs = [
			'--import',
			nodeRequirePreload,
			'--import',
			tsxLoader,
			'--import',
			viewReferencePreload,
			entryFile,
			...args,
		];
		return { runtime, command: process.execPath, commandArgs, envOverrides, env };
	}

	const commandArgs = ['run', '--preload', viewReferencePreloadPath, entryFile, ...args];
	return { runtime, command: 'bun', commandArgs, envOverrides, env };
}

/**
 * Builds the one launch of `ecopages build`, `ecopages dev`, and `ecopages preview` without `--serve-only`.
 *
 * @remarks
 * The runtime runs the graph's `app.mjs` as its main module, as it ran `app.ts` from source, so `import.meta.main`
 * holds. `<distDir>` is known only once the config ran, so the launch names a placeholder entry in a folder of its
 * own (`entryDir`, which the caller removes when the process exits), and the preload `server-graph-preload.js`, with
 * `--import` on Node and `--preload` on Bun, loads the config the CLI resolves (`--config`, `ECOPAGES_CONFIG_FILE`, or
 * `eco.config.ts`), emits the server graph, into `<distDir>/server` for `build` and `preview` and into a folder of
 * the dev process's own for `dev`, and links the placeholder's folder to it. `dev:watch` (`options.watch`) sets
 * `ECOPAGES_DEV_WATCH`, so the child restarts on every server change instead of swapping the graph. Bun
 * resolves the main module before its preloads, so the placeholder exists from the start. No loader
 * runs: core is a package the graph shares, so the build and the app run on one core, and `app.ts` is evaluated
 * once, from the graph.
 *
 * @param {string[]} args - Entry flags for the app, such as `--keep-going`; the mode goes in `ECOPAGES_MODE`.
 * @param {object} options - CLI options (nodeEnv, runtime, port, etc.).
 * @param {string} entryFile - Path to the entry file (default: `app.ts`).
 * @returns {{ runtime: string, command: string, commandArgs: string[], envOverrides: object, env: object, entryDir: string }}
 */
export function createServerGraphLaunchPlan(args, options, entryFile) {
	const resolvedOptions = options ?? {};
	const { envOverrides, env } = buildLaunchEnv(resolvedOptions);
	envOverrides.ECOPAGES_ENTRY_FILE = entryFile ?? 'app.ts';
	env.ECOPAGES_ENTRY_FILE = envOverrides.ECOPAGES_ENTRY_FILE;
	const entryDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'ecopages-entry-'));
	const entry = path.join(entryDir, 'graph', 'app.mjs');
	fileSystem.write(entry, "throw new Error('The ecopages server graph preload did not run.');\n");
	envOverrides[SERVER_GRAPH_ENTRY_ENV] = entry;
	env[SERVER_GRAPH_ENTRY_ENV] = entry;
	const runtime = detectRuntime(resolvedOptions);
	const commandArgs =
		runtime === 'node'
			? ['--import', serverGraphPreload, path.toNative(entry), ...args]
			: ['run', '--preload', path.fromFileUrl(serverGraphPreload), path.toNative(entry), ...args];
	return {
		runtime,
		command: runtime === 'node' ? process.execPath : 'bun',
		commandArgs,
		envOverrides,
		env,
		entryDir,
	};
}
