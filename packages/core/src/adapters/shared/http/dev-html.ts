/**
 * The request header of the development refetch of the open page that follows a hot update.
 *
 * @remarks
 * The dev server renders such a request instead of answering it from the page cache, so the refetched head carries
 * the Page's Dependencies as the edit left them, also in an app that enables the page cache in development. A server
 * outside development ignores the header, so no client can make it skip its cache.
 */
export const DEV_PAGE_REFETCH_HEADER = 'x-ecopages-page-refetch';

/** Whether a response is HTML, the kind a development server makes a dev document. */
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
