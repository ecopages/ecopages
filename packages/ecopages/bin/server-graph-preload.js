import { createRequire } from 'node:module';
import { isMainThread } from 'node:worker_threads';
import { path } from '@ecopages/file-system/path';

/**
 * Resolves the core module that prepares the build from the app, so the build and the graph it emits share the core the
 * app installs; the CLI's own copy is used when the app does not resolve one.
 */
function resolveServerGraphModule() {
	try {
		const appRequire = createRequire(path.join(path.cwd(), 'package.json'));
		return path.toFileUrl(path.fromNative(appRequire.resolve('@ecopages/core/server-graph'))).href;
	} catch {
		return import.meta.resolve('@ecopages/core/server-graph');
	}
}

/**
 * Preloads `ecopages build`, or `ecopages preview` without `--serve-only`: emits the server graph from the config the
 * CLI chose and makes the entry the runtime runs next, `ECOPAGES_SERVER_GRAPH_ENTRY`, the graph's `app.mjs` (see
 * `prepareServerGraphEntry`).
 *
 * @remarks
 * Worker threads inherit the preload, such as the Lit static-render worker, so it prepares only on the main thread.
 */
if (isMainThread) {
	const { prepareServerGraphEntry } = await import(resolveServerGraphModule());
	await prepareServerGraphEntry(path.fromNative(process.env.ECOPAGES_SERVER_GRAPH_ENTRY ?? ''));
}
