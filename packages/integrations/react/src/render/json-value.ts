/** A value JSON loses or changes, in words, and where it was found. */
export type NonJsonValue = { what: string; path: string };

/**
 * Finds the first value under `path` that the other side of a JSON message would not get as it is.
 *
 * @remarks
 * `undefined` as a property is left out by JSON, which reads the same, so only one in an array counts.
 *
 * @param around - The objects that hold `value`, to find one that holds itself.
 */
export function findNonJsonValue(
	value: unknown,
	path: string,
	around: readonly object[] = [],
): NonJsonValue | undefined {
	const what = describeNonJson(value);
	if (what) return { what, path };
	if (typeof value !== 'object' || value === null) return undefined;
	if (around.includes(value)) return { what: 'an object that holds itself', path };
	const holders = [...around, value];
	if (!Array.isArray(value)) return findInEntries(Object.entries(value), path, holders);
	const gap = value.findIndex((entry) => entry === undefined);
	return gap >= 0
		? { what: 'undefined in an array', path: `${path}.${gap}` }
		: findInEntries(value.entries(), path, holders);
}

function findInEntries(
	entries: Iterable<[number | string, unknown]>,
	path: string,
	around: readonly object[],
): NonJsonValue | undefined {
	for (const [key, child] of entries) {
		const found = findNonJsonValue(child, `${path}.${key}`, around);
		if (found) return found;
	}
	return undefined;
}

/** Describes `value` when JSON loses or changes it, whatever it holds. */
function describeNonJson(value: unknown): string | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? undefined : `${value}`;
	if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') {
		return `a ${typeof value}`;
	}
	if (typeof value !== 'object' || value === null) return undefined;
	const prototype: unknown = Object.getPrototypeOf(value);
	if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
		return `a ${value.constructor?.name ?? 'class instance'}`;
	}
	return '$$typeof' in value ? 'a React element' : undefined;
}
