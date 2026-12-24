import { constants } from 'node:os';
import { appLogger } from '../../global/app-logger.ts';
import { describeStopFailure, SERVER_STOP_LIMITS } from './app-stop.ts';

/**
 * How long after the first stop signal another one counts as the same request.
 *
 * @remarks
 * A terminal sends Ctrl-C to every process of the command, and the CLI and a package manager's `run` each forward it
 * too, so one press reaches the server several times.
 */
const REPEATED_SIGNAL_MS = 500;

const STOP_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

const stops = new Set<() => Promise<void>>();
let stoppingSince: number | undefined;

function onSignal(signal: NodeJS.Signals): void {
	if (stoppingSince !== undefined) {
		if (performance.now() - stoppingSince >= REPEATED_SIGNAL_MS) process.exit(128 + constants.signals[signal]);
		return;
	}
	stoppingSince = performance.now();
	appLogger.info(
		`Received ${signal}: finishing open requests and stopping within ${SERVER_STOP_LIMITS.totalMs / 1000} seconds. Send it again to stop now.`,
	);
	void Promise.allSettled([...stops].map((stop) => stop())).then((results) => {
		const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
		for (const failure of failures) appLogger.error(`Failed to stop the server: ${describeStopFailure(failure)}`);
		process.exit(failures.length > 0 ? 1 : 0);
	});
}

/**
 * Calls `stop` on the first SIGTERM or SIGINT and ends the process once it settled, with code 0, or 1 when it failed.
 *
 * @remarks
 * A further signal ends the process at once, with the code a shell gives that signal. Other listeners of the signal run
 * too, but the process does not wait for them. Several apps in one process stop together.
 *
 * @returns A function that gives the signals back, for an app that stopped by itself.
 */
export function stopOnSignals(stop: () => Promise<void>): () => void {
	if (stops.size === 0) for (const signal of STOP_SIGNALS) process.on(signal, onSignal);
	stops.add(stop);
	return () => {
		if (!stops.delete(stop) || stops.size > 0) return;
		for (const signal of STOP_SIGNALS) process.off(signal, onSignal);
	};
}
