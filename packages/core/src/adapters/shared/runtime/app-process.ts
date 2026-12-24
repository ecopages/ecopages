import { constants } from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { appLogger } from '../../../global/app-logger.ts';
import { SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';

/**
 * How long open responses may run on after a stop signal.
 *
 * @remarks
 * Docker kills a container 10 seconds after it asked it to stop, so the server ends 2 seconds before that and still
 * tears its Integrations down.
 */
export const STOP_SIGNAL_DRAIN_MS = 8_000;

/**
 * How long after the first stop signal another one counts as the same request.
 *
 * @remarks
 * A terminal sends Ctrl-C to every process of the command, and the CLI and a package manager's `run` each forward it
 * too, so one press reaches the server several times.
 */
const REPEATED_SIGNAL_MS = 500;

const STOP_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/**
 * Whether the process runs the `app.mjs` of the graph in `serverDir` as its main module, under `ecopages` or alone.
 *
 * @remarks
 * Only then does the process belong to the app: a program that imports `app.mjs` keeps its signals and its lifetime.
 * The name is compared first, so a start reads no file outside its bundle.
 */
export function runsAsMainModule(serverDir: string): boolean {
	const main = process.argv[1];
	const entry = path.join(serverDir, SERVER_BUNDLE_FILENAME);
	return (
		main !== undefined &&
		path.basename(path.fromNative(main)) === SERVER_BUNDLE_FILENAME &&
		fileSystem.exists(main) &&
		fileSystem.exists(entry) &&
		fileSystem.realpath(main) === fileSystem.realpath(entry)
	);
}

/**
 * Calls `stop` on the first SIGTERM or SIGINT and ends the process with code 0 once it is done, or 1 when it fails.
 *
 * @remarks
 * A further signal ends the process at once, with the code a shell gives that signal. When the app listens for the
 * signal itself, its listener decides alone, as it did before the server had one.
 */
export function stopOnSignals(stop: () => Promise<void>): void {
	let stoppingSince: number | undefined;
	for (const signal of STOP_SIGNALS) {
		const onSignal = () => {
			if (process.listeners(signal).some((listener) => listener !== onSignal)) return;
			if (stoppingSince !== undefined) {
				if (performance.now() - stoppingSince < REPEATED_SIGNAL_MS) return;
				process.exit(128 + constants.signals[signal]);
			}
			stoppingSince = performance.now();
			appLogger.info(
				`Received ${signal}: finishing open requests for at most ${STOP_SIGNAL_DRAIN_MS / 1000} seconds. Send it again to stop now.`,
			);
			stop().then(
				() => process.exit(0),
				(error: unknown) => {
					appLogger.error('Failed to stop the server', error instanceof Error ? error : String(error));
					process.exit(1);
				},
			);
		};
		process.on(signal, onSignal);
	}
}

/** How long a finished build waits for its process to end before it says what keeps it open. */
const BUILD_EXIT_GRACE_MS = 5_000;

/**
 * Warns when the process of a finished build has not ended a while later, with the kinds of work that hold it open.
 *
 * @remarks
 * The timer does not hold the process open itself. The build never ends the process: that would hide the work, and
 * cut off what a module may still be writing.
 */
export function warnWhenBuildStaysOpen(): void {
	setTimeout(() => {
		const counts = new Map<string, number>();
		for (const kind of process.getActiveResourcesInfo()) {
			if (kind !== 'TTYWrap' && kind !== 'PipeWrap') counts.set(kind, (counts.get(kind) ?? 0) + 1);
		}
		const held = [...counts].map(([kind, count]) => `${count} ${kind}`).join(', ');
		appLogger.warn(
			`The build is finished, but its process does not end: ${held || 'something'} is still open. ecopages build runs app.ts and every module it imports, so a timer, a queue or a connection one of them opens runs during the build too. Open it in the callback of app.start(), which runs only when the server listens.`,
		);
	}, BUILD_EXIT_GRACE_MS).unref();
}
