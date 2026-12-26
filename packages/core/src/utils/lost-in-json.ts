/** A value JSON drops or changes, in words such as `a Date`, and its place, such as `props.post.date`. */
export type LostInJson = { what: string; path: string };

/** Describes `value` itself when JSON drops or changes it. */
function describeLostValue(value: unknown): string | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? undefined : `${value}`;
	if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') {
		return `a ${typeof value}`;
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
	const prototype: unknown = Object.getPrototypeOf(value);
	if (prototype === Object.prototype || prototype === null) return undefined;
	return `a ${value.constructor?.name || 'class instance'}`;
}

/**
 * Finds the first value that does not arrive as it was sent, because JSON drops or changes it.
 *
 * @remarks
 * For values that cross between server and browser, such as the props of a root an Integration hydrates: with other props
 * than the server had, the browser renders something else. A property that is `undefined` reads the same once JSON left
 * it out, so it counts as kept.
 *
 * @param path - Names `value` in the result, such as `props`.
 * @returns `undefined` when JSON keeps everything.
 */
export function findLostInJson(value: unknown, path: string): LostInJson | undefined {
	return findLost(value, path, []);
}

function findLost(value: unknown, path: string, around: readonly object[]): LostInJson | undefined {
	const what = describeLostValue(value);
	if (what) return { what, path };
	if (typeof value !== 'object' || value === null) return undefined;
	if (around.includes(value)) return { what: 'an object that holds itself', path };
	const holders = [...around, value];
	const entries = Array.isArray(value) ? value.entries() : Object.entries(value);
	for (const [key, child] of entries) {
		const childPath = `${path}.${key}`;
		if (child === undefined && Array.isArray(value)) return { what: 'undefined in an array', path: childPath };
		const lost = findLost(child, childPath, holders);
		if (lost) return lost;
	}
	return undefined;
}
