/** The text of a value, or `undefined` for one that has none, such as a function or a class instance. */
function describeValue(value: unknown, parents: readonly unknown[]): string | undefined {
	if (value === null) return 'null';
	if (typeof value === 'function' || typeof value === 'symbol') return undefined;
	if (typeof value !== 'object') return `${typeof value} ${JSON.stringify(String(value))}`;
	if (value instanceof Date) return `date ${value.getTime()}`;
	const isArray = Array.isArray(value);
	const prototype: unknown = Object.getPrototypeOf(value);
	if (parents.includes(value) || !(isArray || prototype === Object.prototype || prototype === null)) return undefined;
	const parts: string[] = [];
	for (const [name, part] of Object.entries(value)) {
		const text = describeValue(part, [...parents, value]);
		if (text === undefined) return undefined;
		parts.push(`${JSON.stringify(name)}: ${text}`);
	}
	return `${isArray ? `array ${value.length}` : 'object'} {${parts.join()}}`;
}

/**
 * A text two sets of props share only when they render the same server HTML, apart from their children.
 *
 * @returns `undefined` for props that hold a value nothing can compare, such as a function.
 */
export function describeProps(props: Record<string, unknown>): string | undefined {
	const { children: _, ...own } = Object.fromEntries(
		Object.keys(props).map((name) => [name, name === 'children' ? undefined : props[name]]),
	);
	const text = describeValue(own, []);
	return text && `${'children' in props ? 'with' : 'without'} children ${text}`;
}
