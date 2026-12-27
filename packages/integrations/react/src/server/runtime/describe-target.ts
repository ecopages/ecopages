/** A redirect target for a message: its path, or only the origin when that is another one. A query can hold a token. */
export function describeTarget(target: string, base: string): string {
	if (!URL.canParse(target, base)) return 'another address';
	const url = new URL(target, base);
	return url.origin === new URL(base).origin ? url.pathname : url.origin;
}
