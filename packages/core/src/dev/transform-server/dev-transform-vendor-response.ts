import { contentHash } from '../../utils/content-hash.ts';

/** The response for a served vendor file: `no-cache` with a content `ETag`, or `304` when `ifNoneMatch` still matches. */
export function createVendorResponse(url: string, content: string, ifNoneMatch?: string | null): Response {
	const etag = `"${contentHash(content, 16)}"`;

	const headers = { 'Cache-Control': 'no-cache', ETag: etag };
	if (matchesIfNoneMatch(ifNoneMatch, etag)) {
		return new Response(null, { status: 304, headers });
	}

	return new Response(content, {
		headers: { ...headers, 'Content-Type': resolveVendorContentType(url) },
	});
}

function resolveVendorContentType(url: string): string {
	if (url.endsWith('.css')) return 'text/css';
	if (url.endsWith('.map')) return 'application/json';
	return 'application/javascript';
}

/**
 * Whether an `If-None-Match` header matches `etag` under the weak comparison of
 * RFC 9110: any listed tag equal to it once `W/` is stripped, or `*`.
 */
function matchesIfNoneMatch(ifNoneMatch: string | null | undefined, etag: string): boolean {
	if (!ifNoneMatch) {
		return false;
	}

	return ifNoneMatch.split(',').some((tag) => {
		const trimmed = tag.trim();
		return trimmed === '*' || trimmed.replace(/^W\//u, '') === etag;
	});
}

/**
 * The answer to a request that names a vendor graph version other than the current one.
 *
 * @remarks
 * The document that asked holds files of the earlier graph, and a file of the current one could load a module
 * twice, such as a Browser Runtime that moved into another chunk. The answer is an error status, not a module: a
 * module body cannot run before its static imports link, so a stub that exports nothing would fail a named import
 * first, while a refused import evaluates nothing. The commit of the new graph made the HMR server tell the document
 * to reload, and a document that connects later is told on connect. Vite answers an outdated pre-bundled dependency
 * the same way, with `504`; `409` fits better here, because the server is not a gateway and the request conflicts
 * with the graph it holds.
 */
export function createOutdatedGraphResponse(): Response {
	return new Response('This document holds files of an earlier vendor graph; it reloads.', {
		status: 409,
		statusText: 'Outdated Vendor Graph',
		headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store, must-revalidate' },
	});
}
