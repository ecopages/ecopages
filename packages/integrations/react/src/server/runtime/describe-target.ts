/** A redirect target for a message: its path, or only the origin when that is another one. A query can hold a token. */
export function describeTarget(target: string, base: string): string {
	const url = URL.parse(target, base);
	if (!url) return 'another address';
	return url.origin === new URL(base).origin ? url.pathname : url.origin;
}
