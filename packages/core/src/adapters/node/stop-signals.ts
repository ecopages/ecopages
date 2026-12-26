import { constants } from 'node:os';
import { appLogger } from '../../global/app-logger.ts';
import { formatErrorChain } from '../../utils/format-error-chain.ts';
import { SERVER_STOP_LIMITS } from './app-stop.ts';

/**
 * How long after the first stop signal another one counts as the same request.
 *
 * @remarks
 * A terminal sends Ctrl-C to every process of the command, and the CLI and a package manager's `run` each forward it
 * too, so one press reaches the server several times.
 */
const REPEATED_SIGNAL_MS = 500;

const STOP_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

type StopRegistry = {
	stops: Set<() => Promise<void>>;
	onSignal: (signal: NodeJS.Signals) => void;
};

/**
 * Where the process keeps the apps to stop.
 *
 * @remarks
 * Each standalone build holds its own copy of this module. Two of them in one process share the registry, so the first
 * app that stopped does not end the process while the other still stops. Other versions of core read this shape too,
 * so a changed shape needs a new symbol name.
 */
const STOP_REGISTRY = Symbol.for('ecopages.stop-registry');

function stopRegistry(): StopRegistry {
	const holder = process as typeof process & { [STOP_REGISTRY]?: StopRegistry };
	return (holder[STOP_REGISTRY] ??= { stops: new Set(), onSignal });
}

let phase: 'running' | 'stopping' | 'stopping, a further signal ends it' = 'running';

/**
 * Lets a further signal end the process, from {@link REPEATED_SIGNAL_MS} on.
 *
 * @remarks
 * A callback that blocks the event loop holds back both this timer and the repeated signals. The timer then runs
 * first, so the immediate lets the signals that already wait be read before.
 */
function acceptFurtherSignalLater(): void {
	setTimeout(() => {
		setImmediate(() => (phase = 'stopping, a further signal ends it'));
	}, REPEATED_SIGNAL_MS);
}

function onSignal(signal: NodeJS.Signals): void {
	if (phase === 'stopping') return;
	if (phase !== 'running') process.exit(128 + constants.signals[signal]);
	phase = 'stopping';
	acceptFurtherSignalLater();
	appLogger.info(
		`Received ${signal}: finishing open requests and stopping within ${SERVER_STOP_LIMITS.totalMs / 1000} seconds. Send it again to stop now.`,
	);
	void Promise.allSettled([...stopRegistry().stops].map((stop) => stop())).then((results) => {
		const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
		for (const failure of failures) appLogger.error(`Failed to stop the server: ${formatErrorChain(failure)}`);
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
	const registry = stopRegistry();
	if (registry.stops.size === 0) for (const signal of STOP_SIGNALS) process.on(signal, registry.onSignal);
	registry.stops.add(stop);
	return () => {
		if (!registry.stops.delete(stop) || registry.stops.size > 0) return;
		for (const signal of STOP_SIGNALS) process.off(signal, registry.onSignal);
	};
}
