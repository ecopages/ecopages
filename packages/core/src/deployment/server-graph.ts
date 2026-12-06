import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { AppHost } from '../adapters/app-host.ts';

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
	/**
	 * The working directory of the build that emitted the graph, in the graph's own frame: resolved from {@link dir},
	 * so it moves with the graph.
	 *
	 * @remarks
	 * A relative `createApp({ configFile })`, and a relative or omitted `rootDir`, were resolved against the build's
	 * working directory. A start resolves them here, never against its own working directory, so the layout belongs to
	 * the graph's bundle wherever it runs and whatever links lead to it.
	 */
	cwd: string;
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
};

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
	/** The build's working directory, relative to the graph's directory, or absolute when it has no relative form. */
	cwd: string;
	/** The source config, relative to the graph's directory, or absolute when it has no relative form. */
	sourceConfig?: string;
	/** Other paths of the source config, in the form of {@link sourceConfig} ({@link ServerGraph.sourceConfigAliases}). */
	sourceConfigAliases?: readonly string[];
};

/**
 * The graph at `location`, with the paths in the form of `@ecopages/file-system/path`.
 *
 * @throws When `location` records no `cwd`, as a graph an older core built does.
 */
export function serverGraphAt(location: ServerGraphLocation): ServerGraph {
	const dir = path.resolve(path.fromFileUrl(location.url));
	if (typeof location.cwd !== 'string') {
		throw new Error(
			`The server graph in ${dir} records no build working directory, so an older @ecopages/core built it. Run ecopages build again.`,
		);
	}
	return {
		dir,
		cwd: path.resolve(dir, location.cwd),
		sourceConfig: location.sourceConfig === undefined ? undefined : path.resolve(dir, location.sourceConfig),
		sourceConfigAliases: (location.sourceConfigAliases ?? []).map((alias) => path.resolve(dir, alias)),
	};
}

/**
 * The build output directory a graph emitted for `ecopages start` belongs to: the folder that holds its `server/`.
 *
 * @remarks
 * A graph that runs without an app `ecopages build`, `preview` or `dev` prepared is the graph of a deployed bundle,
 * and its bundle owns the layout: the client output and the deploy manifest resolve from here.
 */
export function serverGraphBundleDir(graph: ServerGraph): string {
	return path.dirname(graph.dir);
}

/** An app the `ecopages` CLI prepared for its graph's `createApp`, and the host that brings its build or dev. */
export type PreparedServerGraphApp = { appConfig: EcoPagesAppConfig; host: AppHost };

/**
 * The apps `ecopages build`, `ecopages preview` and `ecopages dev` prepared for their graph's `createApp`, by real
 * graph directory.
 *
 * @remarks
 * Module state of core, which the build and the graph share: core is one package in the process, since the graph
 * keeps it external and refuses to bundle a copy (`createOneCorePlugin`).
 */
const preparedApps = new Map<string, PreparedServerGraphApp>();

function graphKey(dir: string): string {
	return fileSystem.exists(dir) ? fileSystem.realpath(dir) : path.resolve(dir);
}

/**
 * Hands the app the CLI prepared for the graph in `dir` to the graph's own `createApp`, which then loads no config
 * and sets no Processor up a second time, with the `host` that brings it the build or dev.
 */
export function registerPreparedServerGraphApp(dir: string, appConfig: EcoPagesAppConfig, host: AppHost): void {
	preparedApps.set(graphKey(dir), { appConfig, host });
}

/** The app prepared for the graph in `dir`, or `undefined` when none was. */
export function peekPreparedServerGraphApp(dir: string): PreparedServerGraphApp | undefined {
	return preparedApps.get(graphKey(dir));
}

/** Takes the app prepared for the graph in `dir`, so a later `createApp` in the same graph loads its own. */
export function takePreparedServerGraphApp(dir: string): PreparedServerGraphApp | undefined {
	const prepared = peekPreparedServerGraphApp(dir);
	preparedApps.delete(graphKey(dir));
	return prepared;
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
