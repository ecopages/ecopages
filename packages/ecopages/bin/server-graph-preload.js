import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';

/** The placeholder entry the CLI launched, which this preload replaces with the graph's `app.mjs`. */
const SERVER_GRAPH_ENTRY_ENV = 'ECOPAGES_SERVER_GRAPH_ENTRY';

/**
 * Resolves the core module that prepares the graph from the entry file, so the graph runs on the core the app
 * imports.
 *
 * @remarks
 * Not from the working directory, which may resolve another copy, such as a workspace root that installs another
 * version: the build would then prepare one core and the graph run another. Without a core the app resolves, the
 * graph could not run either, so the preload fails rather than take the CLI's own copy.
 * @param {string} entryFile - Absolute path of the source entry, `ECOPAGES_ENTRY_FILE` from the working directory.
 * @returns {string} The `file:` URL of `@ecopages/core/server-graph`.
 */
function resolveServerGraphModule(entryFile) {
	try {
		const appRequire = createRequire(entryFile);
		return path.toFileUrl(path.fromNative(appRequire.resolve('@ecopages/core/server-graph'))).href;
	} catch (error) {
		throw new Error(
			`ecopages could not resolve @ecopages/core/server-graph from ${entryFile}. Install @ecopages/core in the app.`,
			{ cause: error },
		);
	}
}

/**
 * Preloads `ecopages build`, `ecopages dev`, or `ecopages preview` without `--serve-only`: emits the server graph from
 * the config the CLI chose and makes the entry the runtime runs next, `ECOPAGES_SERVER_GRAPH_ENTRY`, the graph's
 * `app.mjs` (see `prepareServerGraphEntry`, and `prepareDevServerGraphEntry` for a child whose `ECOPAGES_MODE` is `dev`).
 * The prepared app goes to the graph with its app host, the build host or the dev host, which is how the app reaches
 * build and dev code: `ecopages start` runs no preload, so its app has no host and only serves.
 *
 * @remarks
 * Acts only in the process the CLI launched. Every process the app starts inherits the preload: a Worker thread, such
 * as the Lit static-render worker, and a `child_process.fork()` child, which also inherits the environment. The
 * preload consumes `ECOPAGES_SERVER_GRAPH_ENTRY` before any app code runs, so neither sees it and none prepares a
 * build of its own, which would empty `<distDir>` under the running one.
 */
const graphEntry = process.env[SERVER_GRAPH_ENTRY_ENV];
delete process.env[SERVER_GRAPH_ENTRY_ENV];
if (graphEntry) {
	const entryFile = path.resolve(path.cwd(), process.env.ECOPAGES_ENTRY_FILE || 'app.ts');
	const { prepareServerGraphEntry, prepareDevServerGraphEntry } = await import(resolveServerGraphModule(entryFile));
	const prepare = process.env.ECOPAGES_MODE === 'dev' ? prepareDevServerGraphEntry : prepareServerGraphEntry;
	await prepare(path.fromNative(graphEntry));
}
