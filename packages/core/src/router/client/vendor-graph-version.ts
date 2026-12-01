/**
 * The name of the `<meta>` element in which the dev server stamps the vendor graph version a page was rendered at.
 *
 * @remarks
 * Only `ecopages dev` writes it. A page without it, such as any production page, belongs to no vendor graph.
 */
export const VENDOR_GRAPH_VERSION_META = 'eco-vendor-graph';

/** The query parameter the HMR client sends the version of its page in, when it connects. */
export const VENDOR_GRAPH_VERSION_PARAM = 'vendorGraph';

/** The vendor graph version a document was rendered at, or `null` when it carries none. */
export function readVendorGraphVersion(doc: Document): string | null {
	return doc.querySelector(`meta[name="${VENDOR_GRAPH_VERSION_META}"]`)?.getAttribute('content') ?? null;
}

/**
 * Whether a soft navigation from `current` to `next` keeps every loaded module consistent.
 *
 * @remarks
 * A document of another vendor graph version may import files of a build the current page did not load, beside
 * files of the build it did, which could load one package twice. A router makes a full navigation to such a page
 * instead of swapping it in. Documents without a version, as in production, always match.
 */
export function isSameVendorGraph(next: Document, current: Document = document): boolean {
	const currentVersion = readVendorGraphVersion(current);
	const nextVersion = readVendorGraphVersion(next);
	return currentVersion === null || nextVersion === null || currentVersion === nextVersion;
}
