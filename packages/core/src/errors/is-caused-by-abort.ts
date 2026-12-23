/**
 * Whether `error` is the abort of `signal`: its reason, or an error with the reason anywhere in its `cause` chain, as
 * the `AbortError` of a Node API has.
 *
 * @remarks
 * It compares the reason itself and not its class, so an error that only happens after the abort, or that comes from
 * the abort of another request, is not taken for it.
 */
export function isCausedByAbort(error: unknown, signal: AbortSignal | undefined): boolean {
	if (!signal?.aborted) return false;
	const seen = new Set<unknown>();
	for (let current = error; !seen.has(current); current = current instanceof Error ? current.cause : undefined) {
		if (current === signal.reason) return true;
		seen.add(current);
	}
	return false;
}
