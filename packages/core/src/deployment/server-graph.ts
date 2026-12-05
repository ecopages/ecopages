import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { getEcopagesEnv } from '../env.ts';
import { SERVER_BUNDLE_DIR } from '../utils/resolve-entry-file.ts';

/**
 * The emitted server graph an app runs from, as the graph records it about itself.
 *
 * @remarks
 * The graph build binds every `createApp` its modules import to the graph (`createServerGraphBindingPlugin`), so
 * each app reads its own graph from the module that created it, with no process state: a wrapper that imports
 * `app.mjs`, or two apps in one host process, need nothing from the launcher.
 */
export type ServerGraph = {
	/** Absolute directory of the emitted graph. */
	dir: string;
	/** Id the graph was emitted with, shared with the other manifests of the same build. */
	buildId?: string;
	/**
	 * Absolute path of the source config the graph was built from, or `undefined` when the graph emitted no config.
	 *
	 * @remarks
	 * The file itself need not exist in a deployment: it names the config a `createApp({ configFile })` must name.
	 */
	sourceConfig?: string;
	/**
	 * Other absolute paths that name the source config, as the build recorded them: the path the CLI was given, when
	 * it reaches the file through a link.
	 *
	 * @remarks
	 * A config is checked against these paths as written, so a start never reads the source config to compare.
	 */
	sourceConfigAliases?: readonly string[];
	/**
	 * The app root and build output directory `ecopages start` ran the graph from, as it named them, when it ran this
	 * graph ({@link launchedDeployment}).
	 *
	 * @remarks
	 * Node names a module by its real path, so through a `dist` that links to a folder of another name the graph's
	 * own directory names neither: the deploy is found from what the launcher resolved, not inferred from the
	 * configured `distDir`.
	 */
	deployment?: ServerGraphDeployment;
};

/** Absolute paths of the app root and build output directory of a deploy, as `ecopages start` named them. */
export type ServerGraphDeployment = { rootDir: string; distDir: string };

/**
 * Where a graph-local module finds its graph, as the module computes it from its own URL.
 *
 * @remarks
 * The module holds no path of the machine that built it, and no path in native form: core turns this into a
 * {@link ServerGraph} ({@link serverGraphAt}).
 */
export type ServerGraphLocation = {
	/** The `file:` URL of the graph's directory. */
	url: string;
	/** The source config, relative to the graph's directory, or absolute when it has no relative form. */
	sourceConfig?: string;
	/** Other paths of the source config, in the form of {@link sourceConfig} ({@link ServerGraph.sourceConfigAliases}). */
	sourceConfigAliases?: readonly string[];
};

/** The graph at `location`, with the paths in the form of `@ecopages/file-system/path`. */
export function serverGraphAt(location: ServerGraphLocation): ServerGraph {
	const dir = path.resolve(path.fromFileUrl(location.url));
	return {
		dir,
		sourceConfig: location.sourceConfig === undefined ? undefined : path.resolve(dir, location.sourceConfig),
		sourceConfigAliases: (location.sourceConfigAliases ?? []).map((alias) => path.resolve(dir, alias)),
		deployment: launchedDeployment(dir),
	};
}

/**
 * The deploy `ecopages start` announced (`ECOPAGES_DEPLOY_ROOT`, `ECOPAGES_DEPLOY_DIST_DIR`), when its server folder
 * is the graph in `dir`.
 *
 * @remarks
 * The variables reach every process the start spawns, so a graph takes them only when the server folder of the
 * announced output directory is the graph's own folder, compared by real path. That reads only inside the build.
 */
function launchedDeployment(dir: string): ServerGraphDeployment | undefined {
	const rootDir = getEcopagesEnv('ECOPAGES_DEPLOY_ROOT');
	const distDir = getEcopagesEnv('ECOPAGES_DEPLOY_DIST_DIR');
	if (!rootDir || !distDir) return undefined;
	const serverDir = path.join(distDir, SERVER_BUNDLE_DIR);
	if (!fileSystem.exists(serverDir) || !fileSystem.exists(dir)) return undefined;
	return fileSystem.realpath(serverDir) === fileSystem.realpath(dir)
		? { rootDir: path.resolve(rootDir), distDir: path.resolve(distDir) }
		: undefined;
}

/**
 * The apps `ecopages build` and `ecopages preview` prepared for their graph's `createApp`, by real graph directory.
 *
 * @remarks
 * Module state of core, which the build and the graph share: core is one package in the process, since the graph
 * keeps it external and refuses to bundle a copy (`createOneCorePlugin`).
 */
const preparedApps = new Map<string, EcoPagesAppConfig>();

function graphKey(dir: string): string {
	return fileSystem.exists(dir) ? fileSystem.realpath(dir) : path.resolve(dir);
}

/**
 * Hands the app `ecopages build` prepared for the graph in `dir` to the graph's own `createApp`, which then loads no
 * config and sets no Processor up a second time.
 */
export function registerPreparedServerGraphApp(dir: string, appConfig: EcoPagesAppConfig): void {
	const key = graphKey(dir);
	preparedApps.set(key, appConfig);
}

/** The app prepared for the graph in `dir`, or `undefined` when none was. */
export function peekPreparedServerGraphApp(dir: string): EcoPagesAppConfig | undefined {
	return preparedApps.get(graphKey(dir));
}

/** Takes the app prepared for the graph in `dir`, so a later `createApp` in the same graph loads its own. */
export function takePreparedServerGraphApp(dir: string): EcoPagesAppConfig | undefined {
	const appConfig = peekPreparedServerGraphApp(dir);
	preparedApps.delete(graphKey(dir));
	return appConfig;
}

/** The output folders an app builds into, relative to its `rootDir`. */
type OutputDirectories = Pick<EcoPagesAppConfig, 'rootDir' | 'distDir' | 'workDir'>;

/**
 * Fails when `app.ts` moves an output folder, `distDir` or `workDir`, away from the one the config file sets, under
 * `ecopages build` or `ecopages preview`, which prepared `prepared` from that config.
 *
 * @remarks
 * The build empties the prepared `<distDir>`, sets the Processors up in its `<workDir>` and emits the server graph into
 * `<distDir>/server` before `app.ts` runs. An app that built into other folders would split the output: the static export in its folder, the
 * graph and its deploy manifest in the config's, which `ecopages start` then refuses. `option` names what `app.ts`
 * passed, as the message shows it. Programmatic hosts outside the CLI prepare no app, so they keep the option.
 */
export function assertServerGraphDirectories(
	option: string,
	prepared: OutputDirectories,
	candidate: OutputDirectories,
	sourceConfig: string | undefined,
): void {
	for (const key of ['distDir', 'workDir'] as const) {
		const configured = path.resolve(prepared.rootDir, prepared[key]);
		const requested = path.resolve(candidate.rootDir, candidate[key]);
		if (requested === configured) continue;
		throw new Error(
			`${option} sets ${key} to ${requested}, but ${sourceConfig ?? 'the config file'} sets ${configured}, and ecopages build and preview prepare the build there, the server graph included, before app.ts runs, so the output would be split. Set ${key} in eco.config.ts, or the file you pass with --config, instead.`,
		);
	}
}

/** Real graph directories whose app started a build or preview in this process. */
const startedGraphs = new Set<string>();

/** Records that an app running from the graph in `dir` started its build or preview. */
export function markServerGraphStarted(dir: string): void {
	startedGraphs.add(graphKey(dir));
}

/** Whether an app running from the graph in `dir` started its build or preview in this process. */
export function wasServerGraphStarted(dir: string): boolean {
	return startedGraphs.has(graphKey(dir));
}
