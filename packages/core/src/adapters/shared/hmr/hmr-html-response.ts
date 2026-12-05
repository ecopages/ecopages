import { buildDefaultErrorHtml } from '../../../route-renderer/error-pages/default-error-pages.ts';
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
