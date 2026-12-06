import { path } from '@ecopages/file-system/path';
import { getEcopagesEnv } from '../env.ts';
import { fileSystem } from '@ecopages/file-system';
import { SERVER_BUNDLE_DIR } from '../utils/resolve-entry-file.ts';
import { serverGraphBundleDir, type ServerGraph } from '../deployment/server-graph.ts';
import { ProductionBundle } from '../deployment/production-bundle.ts';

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
 * Returns the emitted config of a running server graph, or `undefined` outside one.
 *
 * @remarks
 * A graph whose bundle holds a deploy manifest is a deployed build: its config is the one the manifest names,
 * resolved through the same {@link ProductionBundle} the launcher spawned the entry from, so it is checked to lie in
 * the bundle before it is imported, whether `ecopages start` launched the graph or `node dist/server/app.mjs` ran it.
 * A graph without one is still being built, and its config is the `eco.config.mjs` beside it.
 *
 * A graph built from a config file emitted that config beside it, so it is required: without it the deployment is
 * incomplete, and a start must not fall back to the source config the graph was built from.
 *
 * @throws When the graph was built from a config file and its `eco.config.mjs` is missing, or when the config the
 * manifest names lies outside the bundle or links out of it.
 */
function resolveRunningServerBundleConfigPath(graph: ServerGraph | undefined): string | undefined {
	if (!graph) return undefined;
	const candidate = path.join(graph.dir, EMITTED_ECO_CONFIG_FILENAME);
	const missing = () => new Error(`The server graph config ${candidate} is missing. Run \`ecopages build\` again.`);
	const bundle = new ProductionBundle(serverGraphBundleDir(graph));
	if (bundle.readManifest()) {
		const emitted = bundle.emittedConfig();
		if (emitted === undefined && graph.sourceConfig) throw missing();
		return emitted;
	}
	if (fileSystem.exists(candidate)) return candidate;
	if (graph.sourceConfig) throw missing();
	return undefined;
}

/**
 * Resolves the canonical absolute path to the Ecopages config module.
 *
 * @remarks
 * Precedence: explicit `configFile`, then `ECOPAGES_CONFIG_FILE`, then
 * `<cwd>/eco.config.ts`, then the emitted production config. When
 * `preferEmitted` is enabled, the emitted config precedes the source config.
 */
export function resolveEcoConfigPath(options: ResolveEcoConfigPathOptions & { required: false }): string | undefined;
export function resolveEcoConfigPath(options?: ResolveEcoConfigPathOptions): string;
export function resolveEcoConfigPath(options: ResolveEcoConfigPathOptions = {}): string | undefined {
	return resolveEcoConfigPathWithServerBundleDir(options, undefined);
}

/**
 * Resolves the config of an app that runs from the emitted server graph `graph`.
 *
 * @remarks
 * The graph's emitted config is the config: the source file must not load beside the graph's modules. A
 * `configFile` must name the source config the graph was built from, and anything else fails, naming both files,
 * since under the `ecopages` CLI the config is the file the CLI resolves. `ECOPAGES_CONFIG_FILE` follows the same rule.
 */
export function resolveEcoConfigPathFromServerBundle(options: ResolveEcoConfigPathOptions, graph: ServerGraph): string {
	const resolvedPath = resolveEcoConfigPathWithServerBundleDir(options, graph);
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
 * Whether `named`, resolved against the build's working directory in the graph's frame ({@link ServerGraph.cwd}),
 * names a config of `graph`: its own `eco.config.mjs`, which the CLI and in-graph loaders pass, the source config it
 * was built from, or a path of that config the build recorded.
 *
 * @remarks
 * A relative `configFile` was written for the build's working directory, so it resolves there wherever the graph runs:
 * from another working directory, or through a link to its bundle at another depth, it names the same file as in the
 * build. The source config is first compared as written, without reading a file: it is a file of the build machine,
 * which a start must not read. The build records the path the CLI was given beside the real file
 * ({@link ServerGraph.sourceConfigAliases}), so a config reached through a link is named either way, in the build as
 * at start. The graph's own config is compared by real path, since the graph's folder is its real path and a start
 * may name it through a link to the build output, as `ecopages start` does for a `dist` that links elsewhere. Any
 * other path is last compared by real path with the source config, so a second link to it is named too, as before the
 * paths were recorded; that reads the source config only for a path no record names.
 */
export function namesGraphConfig(named: string, graph: ServerGraph): boolean {
	if (!graph.sourceConfig) return true;
	const resolved = path.resolve(graph.cwd, named);
	if ([graph.sourceConfig, ...(graph.sourceConfigAliases ?? [])].includes(resolved)) return true;
	return namesEmittedConfig(resolved, graph) || namesConfigFile(resolved, graph.cwd, graph.sourceConfig);
}

/** Whether the absolute path `file` is the `eco.config.mjs` of `graph`, reached directly or through a link. */
function namesEmittedConfig(file: string, graph: ServerGraph): boolean {
	const emitted = path.join(graph.dir, EMITTED_ECO_CONFIG_FILENAME);
	if (file === emitted) return true;
	if (path.basename(file) !== EMITTED_ECO_CONFIG_FILENAME || !fileSystem.exists(file)) return false;
	return fileSystem.exists(emitted) && fileSystem.realpath(file) === fileSystem.realpath(emitted);
}

/**
 * The explicit config path to use: the running graph's own config, or `configFile` before the variable outside a
 * graph.
 *
 * @remarks
 * In a graph, `configFile` and `ECOPAGES_CONFIG_FILE` may only name the config the graph was built from: the source
 * file must not load beside the graph's modules, and anything else would be ignored, so it fails naming both files.
 */
function resolveExplicitConfigPath(
	options: ResolveEcoConfigPathOptions,
	cwd: string,
	graph: ServerGraph | undefined,
): string | undefined {
	const envPath = getEcopagesEnv(ECOPAGES_CONFIG_FILE_ENV);
	const runningGraphConfigPath = resolveRunningServerBundleConfigPath(graph);
	if (!graph || !runningGraphConfigPath) return options.configFile || envPath;
	if (options.configFile && !namesGraphConfig(options.configFile, graph)) {
		throw createConfigFileMismatchError(options.configFile, graph.cwd, graph.sourceConfig);
	}
	if (envPath && !namesGraphConfig(path.resolve(cwd, envPath), graph)) {
		throw new Error(
			`${ECOPAGES_CONFIG_FILE_ENV} names ${path.resolve(cwd, envPath)}, but the server graph in ${graph.dir} was built from ${graph.sourceConfig}. Unset it, or build again with that config.`,
		);
	}
	return runningGraphConfigPath;
}

function resolveEcoConfigPathWithServerBundleDir(
	options: ResolveEcoConfigPathOptions,
	graph: ServerGraph | undefined,
): string | undefined {
	const cwd = options.cwd ?? path.cwd();
	const required = options.required ?? true;

	const explicitPath = resolveExplicitConfigPath(options, cwd, graph);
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
