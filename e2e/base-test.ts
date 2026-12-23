import {
	test as base,
	type APIRequestContext,
	type APIResponse,
	type BrowserContext,
	type Page,
	type Route,
} from '@playwright/test';

/**
 * Makes a request close its connection once it is answered, so no later request finds it idle.
 *
 * @remarks
 * A server closes a connection that was idle for some seconds. When it is busy at that moment, as on a loaded CI
 * runner, it closes the connection with an unread request on it, and the request fails with `ECONNRESET`. A browser
 * sends such a request again; Playwright's API client does not. All API requests of a worker share one pool of
 * connections, and a request takes an idle one whatever its own headers say, so every request needs this header.
 */
const freshConnection = { connection: 'close' };

/** Playwright's `test` with a `request` that leaves no idle connection behind. */
export const test = base.extend({
	request: async ({ playwright, extraHTTPHeaders }, use) => {
		const request = await playwright.request.newContext({
			extraHTTPHeaders: { ...extraHTTPHeaders, ...freshConnection },
		});
		await use(request);
		await request.dispose();
	},
});

/** `page.request`, which shares the page's cookies, leaving no idle connection behind. */
export function pageRequest({ request }: Page | BrowserContext): Pick<APIRequestContext, 'get' | 'post'> {
	return {
		get: (url, options) => request.get(url, { ...options, headers: { ...options?.headers, ...freshConnection } }),
		post: (url, options) => request.post(url, { ...options, headers: { ...options?.headers, ...freshConnection } }),
	};
}

/** `route.fetch()` with extra `headers`, leaving no idle connection behind. */
export function fetchRoute(route: Route, headers?: Record<string, string>): Promise<APIResponse> {
	return route.fetch({ headers: { ...route.request().headers(), ...headers, ...freshConnection } });
}

export { expect } from '@playwright/test';
