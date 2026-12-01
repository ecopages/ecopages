import { path } from '@ecopages/file-system/path';
import { getEcopagesEnv } from '../env.ts';
import { fileSystem } from '@ecopages/file-system';
import { SERVER_BUNDLE_DIR } from '../utils/resolve-entry-file.ts';
import { currentServerGraphDir, currentServerGraphSourceConfig } from '../deployment/server-graph.ts';

export const DEFAULT_ECO_CONFIG_FILENAME = 'eco.config.ts';

export const ECOPAGES_CONFIG_FILE_ENV = 'ECOPAGES_CONFIG_FILE';

/** The file name of the config module `ecopages build` emits into the server bundle. */
export const EMITTED_ECO_CONFIG_FILENAME = 'eco.config.mjs';

/**
 * Resolves the project root used when `EcoPagesUserConfig.rootDir` is omitted.
 *
 * @remarks
 * Defaults to `cwd` so source configs, in-memory `createApp({ userConfig })`,
 * and production loads of `dist/server/eco.config.mjs` share one rule.
 * `path.resolve` keeps an explicit absolute `rootDir` unchanged.
 */
export function resolveUserConfigRootDir(rootDir?: string, cwd = path.cwd()): string {
	return path.resolve(cwd, rootDir ?? '.');
}

export type ResolveEcoConfigPathOptions = {
	configFile?: string;
	cwd?: string;
	required?: boolean;
	/** Prefer the emitted production config over the source config when both exist. */
	preferEmitted?: boolean;
	/**
	 * The build output directory, relative to `cwd`, whose emitted config may be used.
	 * Without it only a config beside the running server bundle counts as emitted.
	 */
	distDir?: string;
};

/** Resolves the emitted production config of one build output directory without consulting source overrides. */
export function resolveEmittedEcoConfigPath(cwd: string, distDir: string): string | undefined {
	const candidate = path.resolve(cwd, distDir, SERVER_BUNDLE_DIR, EMITTED_ECO_CONFIG_FILENAME);
	return fileSystem.exists(candidate) ? candidate : undefined;
}

/**
 * Returns the emitted config next to the running server graph.
 *
 * @remarks
 * The graph writes its own directory into its copy of core (`currentServerGraphDir()`), so a wrapper that imports
 * `app.mjs` needs no `process.argv[1]`. `ecopages dev` runs from source and keeps using `eco.config.ts`.
 */
function resolveRunningServerBundleConfigPath(serverBundleDir?: string): string | undefined {
	const resolvedServerBundleDir = serverBundleDir ?? currentServerGraphDir();
	if (!resolvedServerBundleDir) return undefined;
	const candidate = path.join(resolvedServerBundleDir, EMITTED_ECO_CONFIG_FILENAME);
	return fileSystem.exists(candidate) ? candidate : undefined;
}

/**
 * Resolves the canonical absolute path to the Ecopages config module.
 *
 * @remarks
 * Precedence: explicit `configFile`, then `ECOPAGES_CONFIG_FILE`, then the
 * emitted config next to a running server graph, then `<cwd>/eco.config.ts`,
 * then the emitted production config. When `preferEmitted` is enabled, the
 * emitted config precedes the source config.
 *
 * In a running server graph, its emitted config is the config: the source file must not load beside the graph's
 * own core. A `configFile` must name the source config the graph was built from, and anything else fails, naming
 * both files, since under the `ecopages` CLI the config is the file the CLI resolves. `ECOPAGES_CONFIG_FILE` still
 * precedes the emitted config, which the CLI uses to pin it.
 */
export function resolveEcoConfigPath(options: ResolveEcoConfigPathOptions & { required: false }): string | undefined;
export function resolveEcoConfigPath(options?: ResolveEcoConfigPathOptions): string;
export function resolveEcoConfigPath(options: ResolveEcoConfigPathOptions = {}): string | undefined {
	return resolveEcoConfigPathWithServerBundleDir(options, currentServerGraphDir(), currentServerGraphSourceConfig());
}

/**
 * @param sourceConfig - The source config the graph in `serverBundleDir` was built from; defaults to the running
 * graph's own record.
 */
export function resolveEcoConfigPathFromServerBundle(
	options: ResolveEcoConfigPathOptions,
	serverBundleDir: string,
	sourceConfig = currentServerGraphDir() === serverBundleDir ? currentServerGraphSourceConfig() : undefined,
): string {
	const resolvedPath = resolveEcoConfigPathWithServerBundleDir(options, serverBundleDir, sourceConfig);
	if (!resolvedPath) throw new Error('Ecopages config path was unexpectedly unresolved.');
	return resolvedPath;
}

function canonicalPath(file: string): string {
	return fileSystem.exists(file) ? fileSystem.realpath(file) : path.resolve(file);
}

/** The error for a `createApp({ configFile })` that names another file than the config the ecopages CLI uses. */
export function createConfigFileMismatchError(configFile: string, cwd: string, cliConfig: string | undefined): Error {
	const used = cliConfig ?? `${path.resolve(cwd, DEFAULT_ECO_CONFIG_FILENAME)}, which does not exist`;
	return new Error(
		`createApp({ configFile: ${JSON.stringify(configFile)} }) names ${path.resolve(cwd, configFile)}, but the ecopages CLI uses ${used}. Under the ecopages CLI the config is the file the CLI resolves: pass --config ${configFile}, or remove configFile.`,
	);
}

/** The error for `createApp({ userConfig })` under the ecopages CLI, which builds and serves from the config file. */
export function createInlineConfigUnderCliError(cliConfig: string | undefined): Error {
	return new Error(
		`createApp({ userConfig }) is not supported under the ecopages CLI: the CLI uses the config file (${cliConfig ?? DEFAULT_ECO_CONFIG_FILENAME}), so an inline config would be ignored. Move the config into eco.config.ts, or the file you pass with --config, and call createApp() without userConfig.`,
	);
}

/** Whether `configFile` names `config`, compared by real path. */
export function namesConfigFile(configFile: string, cwd: string, config: string | undefined): boolean {
	return config !== undefined && canonicalPath(path.resolve(cwd, configFile)) === canonicalPath(config);
}

/**
 * Fails when `createApp({ configFile })` names another config than the running graph was built from.
 *
 * @remarks
 * The graph's own `eco.config.mjs` is accepted too, which is what the Lit static-render worker and other in-graph
 * loaders pass.
 */
function assertGraphBuiltFromConfig(
	configFile: string,
	cwd: string,
	graphConfig: string,
	sourceConfig: string | undefined,
): void {
	if (!sourceConfig) return;
	if (namesConfigFile(configFile, cwd, sourceConfig) || namesConfigFile(configFile, cwd, graphConfig)) return;
	throw createConfigFileMismatchError(configFile, cwd, sourceConfig);
}

/** The explicit config path to use: the running graph's rules, or `configFile` before the variable outside a graph. */
function resolveExplicitConfigPath(
	options: ResolveEcoConfigPathOptions,
	cwd: string,
	runningGraphConfigPath: string | undefined,
	sourceConfig: string | undefined,
): string | undefined {
	const envPath = getEcopagesEnv(ECOPAGES_CONFIG_FILE_ENV);
	if (!runningGraphConfigPath) return options.configFile || envPath;
	if (options.configFile) assertGraphBuiltFromConfig(options.configFile, cwd, runningGraphConfigPath, sourceConfig);
	return envPath || runningGraphConfigPath;
}

function resolveEcoConfigPathWithServerBundleDir(
	options: ResolveEcoConfigPathOptions,
	serverBundleDir: string | undefined,
	sourceConfig?: string,
): string | undefined {
	const cwd = options.cwd ?? path.cwd();
	const required = options.required ?? true;

	const explicitPath = resolveExplicitConfigPath(
		options,
		cwd,
		resolveRunningServerBundleConfigPath(serverBundleDir),
		sourceConfig,
	);
	if (explicitPath) {
		const resolved = path.resolve(cwd, explicitPath);
		if (!fileSystem.exists(resolved)) {
			throw new Error(`Ecopages config file not found: ${resolved}`);
		}
		return resolved;
	}

	const defaultPath = path.resolve(cwd, DEFAULT_ECO_CONFIG_FILENAME);
	const emittedConfigPath = options.distDir ? resolveEmittedEcoConfigPath(cwd, options.distDir) : undefined;
	if (options.preferEmitted && emittedConfigPath) return emittedConfigPath;
	if (fileSystem.exists(defaultPath)) return defaultPath;
	if (emittedConfigPath) return emittedConfigPath;

	if (!required) {
		return undefined;
	}

	throw new Error(`Ecopages config file not found: ${defaultPath}`);
}
