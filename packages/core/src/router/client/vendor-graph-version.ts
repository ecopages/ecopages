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
 * A dev page is pinned to the vendor files of its version by an import map, which a swap cannot change, so a
 * document of another version, or one with a version swapped into one without, as a dev page after a production one
 * on the same origin, gets a full navigation instead. Two documents without a version, as in production, match.
 */
export function isSameVendorGraph(next: Document, current: Document = document): boolean {
	return readVendorGraphVersion(current) === readVendorGraphVersion(next);
}
