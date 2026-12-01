import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';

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
};

/** The graph record a graph-local module passes, with forward slashes and no trailing separator. */
export function normalizeServerGraph(graph: ServerGraph): ServerGraph {
	return {
		dir: path.fromNative(graph.dir).replace(/\/$/u, ''),
		buildId: graph.buildId,
		sourceConfig: graph.sourceConfig && path.fromNative(graph.sourceConfig),
	};
}

/** The apps `ecopages build` and `ecopages preview` prepared for their graph's `createApp`, by real graph directory. */
const preparedApps = new Map<string, EcoPagesAppConfig>();

/**
 * Graph directories prepared in this isolate, readable by every copy of core.
 *
 * @remarks
 * Only to detect a second copy of core: the graph's `createApp` must find the app in the same core instance that
 * prepared it, or the process holds two cores.
 */
const PREPARED_GRAPHS_KEY = Symbol.for('ecopages.preparedServerGraphs');

function preparedGraphDirs(): Set<string> {
	const store = globalThis as typeof globalThis & { [PREPARED_GRAPHS_KEY]?: Set<string> };
	store[PREPARED_GRAPHS_KEY] ??= new Set();
	return store[PREPARED_GRAPHS_KEY];
}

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
	preparedGraphDirs().add(key);
}

/**
 * The app prepared for the graph in `dir`, or `undefined` when none was.
 *
 * @throws When another copy of core prepared that graph: the app and the build would each run their own core.
 */
export function peekPreparedServerGraphApp(dir: string): EcoPagesAppConfig | undefined {
	const key = graphKey(dir);
	const appConfig = preparedApps.get(key);
	if (!appConfig && preparedGraphDirs().has(key)) {
		throw new Error(
			`ecopages prepared the server graph in ${dir} with another copy of @ecopages/core than the graph loads. Install one version of @ecopages/core, so the app and the build share it.`,
		);
	}
	return appConfig;
}

/** Takes the app prepared for the graph in `dir`, so a later `createApp` in the same graph loads its own. */
export function takePreparedServerGraphApp(dir: string): EcoPagesAppConfig | undefined {
	const appConfig = peekPreparedServerGraphApp(dir);
	const key = graphKey(dir);
	preparedApps.delete(key);
	preparedGraphDirs().delete(key);
	return appConfig;
}
