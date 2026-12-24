import { appLogger } from '../../global/app-logger.ts';

/** Work that ends with the app, such as closing a database. A promise it returns is awaited, its value ignored. */
export type OnStopCallback = () => unknown;

/** How long a stop may take. */
export type StopLimits = {
	/** How long open responses, and then page rebuilds, may run on before the `onStop` callbacks. */
	openWorkMs: number;
	/** How long the whole stop may take. */
	totalMs: number;
};

/**
 * The limits of a server that stops.
 *
 * @remarks
 * Docker kills a container 10 seconds after it asked it to stop, so the stop ends 1 second before that, and the
 * callbacks and the teardown keep 3 seconds of it.
 */
export const SERVER_STOP_LIMITS: StopLimits = { openWorkMs: 6_000, totalMs: 9_000 };

/** The limits of a development restart, which the developer waits for. */
export const DEV_RESTART_STOP_LIMITS: StopLimits = { openWorkMs: 1_000, totalMs: 3_000 };

/** Waits until `work` settles, for `ms` at most, and tells whether it settled. */
async function settledWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
	const expired = Promise.withResolvers<false>();
	const timer = setTimeout(() => expired.resolve(false), ms);
	const settled = await Promise.race([Promise.allSettled([work]).then(() => true), expired.promise]);
	clearTimeout(timer);
	return settled;
}

/** The steps of one stop, run one after another; a failed step does not keep the next ones from running. */
export class AppStop {
	private readonly startedAt = performance.now();
	private readonly errors: unknown[] = [];
	private running = 'the start in progress';
	private readonly limits: StopLimits;

	constructor(limits: StopLimits) {
		this.limits = limits;
	}

	/** Runs `work`, which the error of a stop that takes too long names as `name`. */
	async step(name: string, work: () => unknown): Promise<void> {
		this.running = name;
		try {
			await work();
		} catch (error) {
			this.errors.push(error);
		}
	}

	/** Waits for `work` as long as open work may still run, and warns when it goes on without it. */
	async waitForOpenWork(name: string, work: Promise<unknown> | undefined): Promise<void> {
		if (!work) return;
		const left = Math.max(0, this.limits.openWorkMs - (performance.now() - this.startedAt));
		await this.step(name, async () => {
			if (!(await settledWithin(work, left))) appLogger.warn(`The stop goes on, but ${name} did not finish.`);
		});
	}

	/**
	 * Runs the `onStop` callbacks in the order they were added, one after another.
	 *
	 * @remarks
	 * One that is added while they run still runs, last.
	 */
	async runCallbacks(callbacks: readonly OnStopCallback[]): Promise<void> {
		for (const [index, callback] of callbacks.entries()) {
			const name = `onStop callback ${index + 1}${callback.name ? ` (${callback.name})` : ''}`;
			await this.step(name, async () => {
				try {
					await callback();
				} catch (error) {
					throw new Error(`${name} failed`, { cause: error });
				}
			});
		}
	}

	/** Throws what the steps failed with. */
	finish(): void {
		if (this.errors.length === 1) throw this.errors[0];
		if (this.errors.length > 1) throw new AggregateError(this.errors, 'Failed to stop the Ecopages app');
	}

	/**
	 * Settles as `steps` does, or rejects once the stop takes longer than its limit.
	 *
	 * @remarks
	 * The steps are not cancelled, so a process that lives on may still see them finish.
	 */
	async withinLimit(steps: Promise<void>): Promise<void> {
		const expired = Promise.withResolvers<never>();
		const timer = setTimeout(() => {
			const error = new Error(
				`The app did not stop within ${this.limits.totalMs / 1000} seconds: ${this.running} did not end.`,
			);
			expired.reject(this.errors.length > 0 ? new AggregateError([...this.errors, error], error.message) : error);
		}, this.limits.totalMs);
		try {
			await Promise.race([steps, expired.promise]);
		} finally {
			clearTimeout(timer);
		}
	}
}

/** The text of an error a stop failed with, with the errors it holds and their causes. */
export function describeStopFailure(error: unknown): string {
	if (error instanceof Error) {
		const nested = error instanceof AggregateError ? error.errors : [];
		const causes = error.cause === undefined ? [] : [`Caused by: ${describeStopFailure(error.cause)}`];
		return [error.stack ?? error.message, ...nested.map(describeStopFailure), ...causes].join('\n');
	}

	if (typeof error === 'string') {
		return error;
	}

	if (typeof error === 'object' && error !== null) {
		try {
			return JSON.stringify(error) ?? String(error);
		} catch {
			return String(error);
		}
	}

	return String(error);
}
