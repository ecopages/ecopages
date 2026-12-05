import { buildDefaultErrorHtml } from '../../../route-renderer/error-pages/default-error-pages.ts';
import { DEV_RECOVERY_SCRIPT_URL, DEV_STALE_DOCUMENT_META } from '../../../hmr/dev-recovery-script.ts';
import { formatErrorChain } from '../../../utils/format-error-chain.ts';

/**
 * Returns whether a response is HTML and therefore eligible for development client
 * runtime injection.
 */
export function isHtmlResponse(response: Response): boolean {
	const contentType = response.headers.get('Content-Type');
	return contentType !== null && contentType.startsWith('text/html');
}

/**
 * Stops the browser from caching a development HTML response.
 *
 * @remarks
 * The page cache revalidates static HTML with an ETag. Development HTML is
 * sent with `no-store` so the browser loads the new document after an edit,
 * such as a changed stylesheet link from a discovered dependency.
 */
export function withUncachedDevHtml(response: Response): Response {
	const headers = new Headers(response.headers);
	headers.set('Cache-Control', 'no-store, must-revalidate');
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

/**
 * The `500` error document that answers an HTML request while the dev client runtimes cannot be built.
 *
 * @remarks
 * It is the framework document, not a custom 500 page, because a custom page would need the runtimes that failed to
 * load. It names the cause with its chain and is never cached, so the next request builds the runtimes again and,
 * once the cause is fixed, receives the page.
 */
export function createDevClientFailureResponse(error: unknown): Response {
	const details =
		error instanceof Error
			? { message: error.message, stack: formatErrorChain(error) }
			: { message: String(error) };
	return withUncachedDevHtml(
		new Response(buildDefaultErrorHtml(500, details), {
			status: 500,
			headers: { 'Content-Type': 'text/html; charset=utf-8' },
		}),
	);
}

/**
 * The `500` error document that refuses a response made while the vendor graph moved, and, for a request that can be
 * repeated, reloads the page once the graph has settled.
 *
 * @remarks
 * Like {@link createDevClientFailureResponse} it is the framework document and is never cached, and it loads no Browser
 * Runtime, since the runtimes it could name are the ones that moved. With `recover`, it carries the recovery script
 * and the {@link DEV_STALE_DOCUMENT_META} marker, which makes that script reload the page within its shared budget: a
 * request that crosses a rebuild is refused and the client recovers, and the server never renders again to reach
 * consistency.
 *
 * A request that is not safe to repeat gets no recovery: reloading the page the browser holds after a form `POST` can
 * send that request again, and the Endpoint already ran. The document asks the person to reload instead.
 */
export function createStaleDocumentResponse(error: Error, options: { recover: boolean }): Response {
	const message = options.recover ? error.message : `${error.message} Reload the page to continue.`;
	const html = buildDefaultErrorHtml(500, { message, stack: formatErrorChain(error) });
	const tags = options.recover
		? `<meta name="${DEV_STALE_DOCUMENT_META}" content=""><script src="${DEV_RECOVERY_SCRIPT_URL}"></script>`
		: '';
	return withUncachedDevHtml(
		new Response(html.replace('<head>', `<head>${tags}`), {
			status: 500,
			headers: { 'Content-Type': 'text/html; charset=utf-8' },
		}),
	);
}
