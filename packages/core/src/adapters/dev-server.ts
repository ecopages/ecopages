import { path } from '@ecopages/file-system/path';
import type { EcopagesApp } from './node/create-app.ts';
import { prepareDevServerGraph, type PreparedDevServerGraph } from './shared/runtime/server-graph-command.ts';
import { takeServerGraphApp } from '../deployment/server-graph.ts';
import { appLogger } from '../global/app-logger.ts';
import { setRuntimeModeForCliCommand } from '../env.ts';
import { resolveEntryFile, SERVER_BUNDLE_FILENAME } from '../utils/resolve-entry-file.ts';

export type StartDevServerOptions = {
	/** The app's entry, relative to the working directory: by default `ECOPAGES_ENTRY_FILE`, or `app.ts`. */
	entry?: string;
};

/** A dev server running in this process. */
export type DevServer = {
	/** The app the entry created; a restart replaces it. */
	readonly app: EcopagesApp;
	/** Stops the app and removes the graphs the dev server wrote. */
	close(): Promise<void>;
};

type RunningDevServer = { app: EcopagesApp; remove(): void };

/**
 * Runs `ecopages dev` in this process, for a host that embeds the dev server.
 *
 * @remarks
 * It prepares the dev server graph as the dev child of `ecopages dev` does, from the config the CLI would resolve
 * (`ECOPAGES_CONFIG_FILE`, or `eco.config.ts` in the working directory), and imports the graph's `app.mjs`. The entry
 * runs as it does under the CLI: the process runs in development (`NODE_ENV=development`), its `createApp()` is the
 * dev app, and its `app.start()` listens.
 *
 * A change the running server cannot apply, such as an edit to the config or to a module the entry imports, stops the
 * app and starts the dev server again from a new graph, so the edited modules load; {@link DevServer.app} is then
 * the new app. The CLI restarts its child process instead: a host keeps the modules of each restart in memory.
 */
export async function startDevServer(options: StartDevServerOptions = {}): Promise<DevServer> {
	const entry = path.resolve(path.cwd(), options.entry ?? resolveEntryFile());
	setRuntimeModeForCliCommand(true);
	let running: RunningDevServer;
	const launch = async (): Promise<RunningDevServer> => {
		const prepared: PreparedDevServerGraph = await prepareDevServerGraph(entry, {
			restart: (reason) => {
				prepared.remove();
				launch().then(
					(next) => (running = next),
					(error: unknown) => appLogger.error(`The dev server could not restart after ${reason}`, error),
				);
			},
		});
		try {
			await import(path.toFileUrl(path.join(prepared.graph.outdir, SERVER_BUNDLE_FILENAME)).href);
		} catch (error) {
			prepared.remove();
			throw error;
		}
		const app = takeServerGraphApp(prepared.graph.outdir);
		if (!app) {
			prepared.remove();
			throw new Error(`${path.relative(path.cwd(), entry)} created no app: call createApp() when it runs.`);
		}
		return { app, remove: prepared.remove };
	};
	running = await launch();
	return {
		get app() {
			return running.app;
		},
		async close() {
			await running.app.stop();
			running.remove();
		},
	};
}
