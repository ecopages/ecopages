import { withBasePath } from '@ecopages/core';
import { clearNavigationHtmlCache } from '@ecopages/core/client';
import { SERVER_FUNCTION_PATH } from './endpoint-path.ts';

/** Posts the input of a server function, or the props of a part that refreshes, and returns the answer unread. */
export function postToServer(id: string, input: unknown, signal?: AbortSignal): Promise<Response> {
	return fetch(withBasePath(`${SERVER_FUNCTION_PATH}/${id}`), {
		method: 'POST',
		signal,
		headers: { 'Content-Type': 'application/json' },
		body: input === undefined ? undefined : JSON.stringify(input),
	});
}

/**
 * Calls a server function, and drops the pages the client routers keep.
 *
 * @remarks
 * A function may change what any page shows, and only the server knows which. They are dropped before the call, so a
 * navigation during it asks the server, and once it has ended, since a page fetched meanwhile may be older than the
 * change. A call that fails can have changed something first.
 */
export async function callServerFunction(id: string, input: unknown, signal?: AbortSignal): Promise<Response> {
	clearNavigationHtmlCache();
	try {
		return await postToServer(id, input, signal);
	} finally {
		clearNavigationHtmlCache();
	}
}
