import { path } from '@ecopages/file-system/path';
import { getEcopagesEnv } from '../environment.ts';
import { fileSystem } from '@ecopages/file-system';
import { ProductionBundle } from '../deployment/production-bundle.ts';
import { peekPreparedServerGraphApp, serverGraphBundleDir, type ServerGraph } from '../deployment/server-graph.ts';
import { requireBuildRuntime } from '../utils/app-runtime.ts';
import type { EcoPagesAppConfig } from './internal-types.ts';

export const DEFAULT_ECO_CONFIG_FILENAME = 'eco.config.ts';

export const ECOPAGES_CONFIG_FILE_ENV = 'ECOPAGES_CONFIG_FILE';

/**
 * Resolves the project root used when `EcoPagesUserConfig.rootDir` is omitted.
 *
 * @remarks
 * Defaults to `cwd` so source configs and in-memory `createApp({ userConfig })` share one rule.
 * `path.resolve` keeps an explicit absolute `rootDir` unchanged.
 */
export function resolveUserConfigRootDir(rootDir?: string, cwd = path.cwd()): string {
	return path.resolve(cwd, rootDir ?? '.');
}

export type ResolveEcoConfigPathOptions = {
	configFile?: string;
	cwd?: string;
	required?: boolean;
};

/**
 * Resolves the canonical absolute path to the Ecopages config module.
 *
 * @remarks
 * Precedence: explicit `configFile`, then `ECOPAGES_CONFIG_FILE`, then `<cwd>/eco.config.ts`.
 */
export function resolveEcoConfigPath(options: ResolveEcoConfigPathOptions & { required: false }): string | undefined;
export function resolveEcoConfigPath(options?: ResolveEcoConfigPathOptions): string;
export function resolveEcoConfigPath(options: ResolveEcoConfigPathOptions = {}): string | undefined {
	const cwd = options.cwd ?? path.cwd();
	const explicitPath = options.configFile || getEcopagesEnv(ECOPAGES_CONFIG_FILE_ENV);
	if (explicitPath) {
		const resolved = path.resolve(cwd, explicitPath);
		if (!fileSystem.exists(resolved)) {
			throw new Error(`Ecopages config file not found: ${resolved}`);
		}
		return resolved;
	}

	const defaultPath = path.resolve(cwd, DEFAULT_ECO_CONFIG_FILENAME);
	if (fileSystem.exists(defaultPath)) return defaultPath;
	if (options.required === false) return undefined;
	throw new Error(`Ecopages config file not found: ${defaultPath}`);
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
 * names the source config `graph` was built from, or a path of that config the build recorded.
 *
 * @remarks
 * A relative `configFile` was written for the build's working directory, so it resolves there wherever the graph runs:
 * from another working directory, or through a link to its bundle at another depth, it names the same file as in the
 * build. The source config is first compared as written, without reading a file: it is a file of the build machine,
 * which a start must not read. The graph records the path the CLI was given beside the real file
 * ({@link ServerGraph.sourceConfigAliases}), so a config reached through a link is named either way.
 *
 * In `ecopages build` and `ecopages dev`, which prepared the app from the source, any other path is compared by real
 * path with the source config, so a second link to it is named too; the caller records it
 * ({@link recordConfigSpelling}) for the deploy manifest. A start, with no prepared app, compares it with the paths
 * the manifest records as written instead, and reads only the manifest.
 */
export function namesGraphConfig(named: string, graph: ServerGraph): boolean {
	if (!graph.sourceConfig) return true;
	const resolved = path.resolve(graph.cwd, named);
	if ([graph.sourceConfig, ...(graph.sourceConfigAliases ?? [])].includes(resolved)) return true;
	const prepared = peekPreparedServerGraphApp(graph.dir);
	if (!prepared) {
		const recorded = new ProductionBundle(serverGraphBundleDir(graph)).readManifest()?.sourceConfigAliases ?? [];
		return recorded.some((alias) => path.resolve(graph.dir, alias) === resolved);
	}
	return namesConfigFile(resolved, graph.cwd, graph.sourceConfig);
}

/**
 * Records `named`, a path {@link namesGraphConfig} accepted for the app the CLI prepared, when the graph does not
 * record it, so the deploy manifest lists it and a start accepts it as written
 * (`BuildRuntime.acceptedConfigSpellings`).
 *
 * @remarks
 * The manifest lists each path relative to the graph. A path with no relative form, on another Windows drive than the
 * graph, is not recorded, so `dist/` holds no absolute path of the build machine and a start rejects it as it rejects
 * any path the build did not record.
 */
export function recordConfigSpelling(appConfig: EcoPagesAppConfig, named: string, graph: ServerGraph): void {
	const resolved = path.resolve(graph.cwd, named);
	if (!graph.sourceConfig || [graph.sourceConfig, ...(graph.sourceConfigAliases ?? [])].includes(resolved)) return;
	const spelling = path.relative(graph.dir, resolved);
	if (path.isAbsolute(spelling)) return;
	requireBuildRuntime(appConfig).acceptedConfigSpellings.add(spelling);
}
