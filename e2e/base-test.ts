import { test as base } from '@playwright/test';

/**
 * Request options that open a connection for the one request, for a `page.request` call, whose cookies the `request`
 * fixture does not share.
 *
 * @remarks
 * A server closes a connection that was idle for some seconds. When it is busy at that moment, as on a loaded CI
 * runner, it closes the connection with an unread request on it, and the request fails with `ECONNRESET`. A browser
 * sends such a request again; Playwright's API client, which reuses connections across tests, does not.
 */
export const freshConnection = { headers: { connection: 'close' } } as const;

/** Playwright's `test` with a `request` that never reuses a connection ({@link freshConnection}). */
export const test = base.extend({
	request: async ({ playwright, baseURL, extraHTTPHeaders }, use) => {
		const request = await playwright.request.newContext({
			baseURL,
			extraHTTPHeaders: { ...extraHTTPHeaders, ...freshConnection.headers },
		});
		await use(request);
		await request.dispose();
	},
});

export { expect } from '@playwright/test';
