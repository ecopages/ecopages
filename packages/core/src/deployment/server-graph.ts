import { path } from '@ecopages/file-system/path';
import { emittedServerGraph } from './emitted-deployment.ts';

/**
 * Absolute directory of the emitted server graph this process runs, or `undefined` when it runs from source.
 *
 * @remarks
 * The graph build writes the directory into core's own copy (see `emitted-deployment.ts`), so a wrapper that loads
 * `app.mjs`, or two apps in one host process, need no launcher state.
 */
export function currentServerGraphDir(): string | undefined {
	return emittedServerGraph ? path.fromNative(emittedServerGraph.serverDir).replace(/\/$/u, '') : undefined;
}

/** The build id the graph was emitted with, or `undefined` when core runs from source. */
export function currentServerGraphBuildId(): string | undefined {
	return emittedServerGraph?.buildId;
}

/**
 * Absolute path of the source config the running graph was built from, or `undefined` when core runs from source
 * or the graph emitted no config.
 *
 * @remarks
 * Stored relative to the graph, so it names the same file wherever the deployment moved, as long as the graph and
 * the project keep their relative positions. The file itself need not exist in a deployment.
 */
export function currentServerGraphSourceConfig(): string | undefined {
	if (!emittedServerGraph?.sourceConfig) return undefined;
	return path.resolve(path.fromNative(emittedServerGraph.serverDir), emittedServerGraph.sourceConfig);
}
