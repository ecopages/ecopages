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
 * Finds the first value that a browser would not get back as the server sent it, because JSON drops or changes it.
 *
 * @remarks
 * For the props of a root an Integration hydrates: with other props than the server had, the browser renders something
 * else. A property that is `undefined` reads the same once JSON left it out, so it counts as kept.
 *
 * @param path - Names `value` in the result, such as `props`.
 * @returns The value and its place, such as `a Date as props.post.date`, or `undefined` when JSON keeps everything.
 */
export function findLostInJson(value: unknown, path: string): string | undefined {
	return findLost(value, path, []);
}

function findLost(value: unknown, path: string, around: readonly object[]): string | undefined {
	const lost = describeLostValue(value);
	if (lost) return `${lost} as ${path}`;
	if (typeof value !== 'object' || value === null) return undefined;
	if (around.includes(value)) return `an object that holds itself as ${path}`;
	const holders = [...around, value];
	const entries = Array.isArray(value) ? value.entries() : Object.entries(value);
	for (const [key, child] of entries) {
		if (child === undefined && Array.isArray(value)) return `undefined in an array as ${path}.${key}`;
		const lostChild = findLost(child, `${path}.${key}`, holders);
		if (lostChild) return lostChild;
	}
	return undefined;
}
