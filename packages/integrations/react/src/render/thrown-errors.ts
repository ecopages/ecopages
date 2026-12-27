const thrownErrors = new WeakMap<AbortSignal, Map<string, unknown>>();

/**
 * Keeps what a server component threw, for the render of the Page that `signal` belongs to.
 *
 * @remarks
 * React hands an error from one of its renderers to the other as a copy: a plain `Error` that carries `digest`, and in
 * production no message. A redirect or a 404 would be lost in it.
 */
export function keepThrownError(signal: AbortSignal, digest: string, error: unknown): void {
	const errors = thrownErrors.get(signal) ?? new Map<string, unknown>();
	thrownErrors.set(signal, errors.set(digest, error));
}

/** What was thrown for `error`, which is `error` itself unless it is React's copy of one {@link keepThrownError} has. */
export function getThrownError(signal: AbortSignal, error: unknown): unknown {
	if (!(error instanceof Error) || !('digest' in error) || typeof error.digest !== 'string') return error;
	const errors = thrownErrors.get(signal);
	return errors?.has(error.digest) ? errors.get(error.digest) : error;
}
