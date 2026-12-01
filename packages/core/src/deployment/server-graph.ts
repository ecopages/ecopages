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
