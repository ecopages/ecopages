import { path } from '@ecopages/file-system/path';
import { parseEnv } from 'node:util';
import { fileSystem } from '@ecopages/file-system';
import {
	EMITTED_ECO_CONFIG_FILENAME,
	resolveEcoConfigPath,
	resolveEmittedEcoConfigPath,
	resolveProductionServerEntry,
	resolveProductionDistDir,
	assertProductionConfigIdentity,
	ECOPAGES_ENTRY_WATCH_ENV,
	getDevEnvFileNames,
	getEcopagesEnv,
	isEcopagesEnvEnabled,
	SERVER_BUNDLE_FILENAME,
	SERVER_GRAPH_RESULT_ENV,
} from '@ecopages/core/cli';

const nodeRequirePreload = import.meta.resolve('./node-require-preload.js');
const tsxLoader = import.meta.resolve('tsx/esm');
const viewReferencePreload = import.meta.resolve('./view-reference-preload.js');
const viewReferencePreloadPath = path.fromFileUrl(viewReferencePreload);
const prepareServerGraphScript = path.fromFileUrl(import.meta.resolve('./prepare-server-graph.js'));

function getEnvFilePaths(nodeEnv) {
	return getDevEnvFileNames(nodeEnv).filter((envFile) => fileSystem.exists(envFile));
}

export function buildEnvOverrides(options) {
	const env = options.nodeEnv ? { NODE_ENV: options.nodeEnv } : {};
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
		env[ECOPAGES_ENTRY_WATCH_ENV] = '1';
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

function inferLaunchMode(args, launchMode) {
	if (launchMode) {
		return launchMode;
	}

	if (args.includes('--build')) {
		return 'build';
	}

	if (args.includes('--preview')) {
		return 'preview';
	}

	if (args.includes('--dev')) {
		return 'dev';
	}

	return 'start';
}

/**
 * Builds the command and environment needed to launch the app.
 *
 * In `start` mode, the server bundle of one build output directory is used
 * directly: `options.distDir` names it, otherwise the only directory below the
 * working directory that holds `server/manifest.json`. A missing or ambiguous
 * bundle throws an error that says how to fix it.
 *
 * In `build`, `dev`, `preview`, and `types` modes, the source entry file is executed via tsx
 * on Node, or as `bun run` with the same forwarded arguments. `--watch` is added for both
 * when watch mode is on.
 *
 * @param {string[]} args - Arguments forwarded to the entry file.
 * @param {object} options - CLI options (nodeEnv, runtime, port, etc.).
 * @param {string} entryFile - Path to the entry file (default: `app.ts`).
 * @param {'build' | 'dev' | 'preview' | 'start' | 'types'} launchMode - The CLI command mode.
 * @returns {{ runtime: string, command: string, commandArgs: string[], envOverrides: object, env: object }}
 * @throws {Error} When `launchMode` is `start` and no single bundle can be selected.
 */

export async function createLaunchPlan(args, options, entryFile, launchMode) {
	const resolvedOptions = options ?? {};
	const resolvedEntryFile = entryFile ?? 'app.ts';
	const { envOverrides, env } = buildLaunchEnv(resolvedOptions);
	envOverrides.ECOPAGES_ENTRY_FILE = resolvedEntryFile;
	env.ECOPAGES_ENTRY_FILE = resolvedEntryFile;
	const runtime = detectRuntime(resolvedOptions);
	const resolvedLaunchMode = inferLaunchMode(args, launchMode);
	const shouldUseBundle = usesProductionBundle(resolvedLaunchMode);
	const distDir = shouldUseBundle
		? await resolveProductionDistDir({ cwd: path.cwd(), distDir: resolvedOptions.distDir })
		: undefined;
	const isExplicitConfig = Boolean(resolvedOptions.configFile || getEcopagesEnv('ECOPAGES_CONFIG_FILE'));
	const resolvedConfigFile = resolveEcoConfigFilePath(resolvedOptions, path.cwd(), {
		preferEmitted: shouldUseBundle && !isExplicitConfig,
		distDir,
	});

	if (shouldUseBundle) {
		const distServerApp = resolveProductionServerEntry(path.cwd(), distDir);
		if (!distServerApp) {
			throw new Error(
				`Production server entry not found in ${path.relative(path.cwd(), distDir) || '.'}. Run \`ecopages build\` again.`,
			);
		}
		const runtimeConfigFile = resolveEmittedEcoConfigPath(path.cwd(), distDir) ?? resolvedConfigFile;
		assertProductionConfigIdentity(path.cwd(), runtimeConfigFile, {
			distDir,
		});
		if (runtimeConfigFile) {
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
			commandArgs: ['run', distServerApp, ...args],
			envOverrides,
			env,
		};
	}

	return createSourceLaunchPlan(runtime, resolvedOptions, resolvedEntryFile, args, envOverrides, env);
}

/**
 * Runs the entry from source: tsx and the preloads on Node, the view reference preload on Bun.
 *
 * @remarks
 * `node-require-preload.js` defines a global `require` for source modules, `view-reference-preload.js` turns the
 * entry's imports of views into View References.
 */
function createSourceLaunchPlan(runtime, options, entryFile, args, envOverrides, env) {
	if (runtime === 'node') {
		const commandArgs = ['--import', nodeRequirePreload, '--import', tsxLoader, '--import', viewReferencePreload];
		if (options.watch) {
			commandArgs.push('--watch');
		}
		commandArgs.push(entryFile, ...args);
		return { runtime, command: process.execPath, commandArgs, envOverrides, env };
	}

	const commandArgs = [];
	if (options.watch) {
		commandArgs.push('--watch');
	}
	commandArgs.push('run', '--preload', viewReferencePreloadPath, entryFile, ...args);
	return { runtime, command: 'bun', commandArgs, envOverrides, env };
}

/**
 * Builds the two launches of `ecopages build` and `ecopages preview`: preparing the server graph from the config
 * the CLI chose, then running the build from that graph.
 *
 * @remarks
 * Preparing runs `prepare-server-graph.js` with the config the CLI resolves (`--config`, `ECOPAGES_CONFIG_FILE`, or
 * `eco.config.ts`), with tsx and the global `require` on Node; it never runs the entry, so the build evaluates
 * `app.ts` once, from the graph. The build then runs the emitted `app.mjs` like `ecopages start` does, with no
 * loader. When the graph emitted a config, `ECOPAGES_CONFIG_FILE` is pinned to it, so the source config never loads
 * beside the graph's core; otherwise it is cleared. `resultFile` receives the prepared graph's directories (see
 * `prepareServerGraph`).
 *
 * @param {string[]} args - Arguments forwarded to the app entry, such as `--build`.
 * @param {object} options - CLI options (nodeEnv, runtime, port, etc.).
 * @param {string} entryFile - Path to the entry file (default: `app.ts`).
 * @param {string} resultFile - File the prepare step writes the prepared graph to.
 * @returns {{ prepare: { runtime: string, command: string, commandArgs: string[], envOverrides: object, env: object }, run: (serverDir: string) => { runtime: string, command: string, commandArgs: string[], envOverrides: object, env: object } }}
 */
export function createServerGraphLaunchPlans(args, options, entryFile, resultFile) {
	const resolvedOptions = options ?? {};
	const resolvedEntryFile = entryFile ?? 'app.ts';
	const { envOverrides, env } = buildLaunchEnv(resolvedOptions);
	envOverrides.ECOPAGES_ENTRY_FILE = resolvedEntryFile;
	env.ECOPAGES_ENTRY_FILE = resolvedEntryFile;
	const runtime = detectRuntime(resolvedOptions);
	const prepareEnv = { ...env, [SERVER_GRAPH_RESULT_ENV]: resultFile };
	const prepare =
		runtime === 'node'
			? {
					runtime,
					command: process.execPath,
					commandArgs: ['--import', nodeRequirePreload, '--import', tsxLoader, prepareServerGraphScript],
					envOverrides,
					env: prepareEnv,
				}
			: {
					runtime,
					command: 'bun',
					commandArgs: ['run', prepareServerGraphScript],
					envOverrides,
					env: prepareEnv,
				};
	const run = (serverDir) => {
		const appEntry = path.join(serverDir, SERVER_BUNDLE_FILENAME);
		const emittedConfig = path.join(serverDir, EMITTED_ECO_CONFIG_FILENAME);
		const { ECOPAGES_CONFIG_FILE: _overrideConfig, ...otherOverrides } = envOverrides;
		const { ECOPAGES_CONFIG_FILE: _envConfig, ...otherEnv } = env;
		const pinned = fileSystem.exists(emittedConfig) ? { ECOPAGES_CONFIG_FILE: emittedConfig } : {};
		const runOverrides = { ...otherOverrides, ...pinned };
		const runEnv = { ...otherEnv, ...pinned };
		return runtime === 'node'
			? {
					runtime,
					command: process.execPath,
					commandArgs: [appEntry, ...args],
					envOverrides: runOverrides,
					env: runEnv,
				}
			: {
					runtime,
					command: 'bun',
					commandArgs: ['run', appEntry, ...args],
					envOverrides: runOverrides,
					env: runEnv,
				};
	};
	return { prepare, run };
}
