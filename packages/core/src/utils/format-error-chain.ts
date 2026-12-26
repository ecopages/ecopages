/**
 * Formats an error, its `cause` chain and the errors of an `AggregateError` as one multi-line string.
 *
 * @remarks
 * `Error.prototype.stack` never includes `cause`, and the app logger prints only `stack`, so a wrapper error such
 * as a render failure would otherwise hide the stack and code frame of the error it wraps. An error without a
 * cause formats to its own stack unchanged. An error met again, such as the cause two failures share or a circular one,
 * is named in one line instead of printed again.
 */
export function formatErrorChain(error: unknown): string {
	const seen = new Set<unknown>();
	const describe = (current: unknown): string => {
		if (!(current instanceof Error)) return describeValue(current);
		if (seen.has(current)) return `${current.name}: ${current.message} (see above)`;
		seen.add(current);
		const nested = current instanceof AggregateError ? current.errors.map(describe) : [];
		const cause = current.cause === undefined ? '' : describe(current.cause);
		const own = current.stack ?? `${current.name}: ${current.message}`;
		return [own, ...nested, cause && `Caused by: ${cause}`].filter(Boolean).join('\n');
	};
	return error === undefined ? '' : describe(error);
}

function describeValue(value: unknown): string {
	if (typeof value !== 'object' || value === null) return String(value);
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return String(value);
	}
}
