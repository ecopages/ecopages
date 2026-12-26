const isBinary = (value: object): boolean =>
	ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Blob;

function findBinary(value: unknown, path: string, seen: Set<object>): string | undefined {
	if (typeof value !== 'object' || value === null || '$$typeof' in value || seen.has(value)) return undefined;
	if (isBinary(value)) return path;
	seen.add(value);
	for (const [key, child] of Object.entries(value)) {
		const found = findBinary(child, `${path}.${key}`, seen);
		if (found) return found;
	}
	return undefined;
}

/**
 * Refuses binary data in the props of a component a server part sends to the browser.
 *
 * @remarks
 * The Flight output of a part is text in the document, and React writes binary data into it as raw bytes, which text
 * does not keep.
 */
export function assertTextProps(name: string, props: unknown): void {
	const binary = findBinary(props, 'props', new Set());
	if (!binary) return;
	throw new TypeError(
		`${name} got binary data as ${binary}, which a server component cannot send in a page. Send a base64 string, or an address the browser loads it from.`,
	);
}
