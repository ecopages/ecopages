import type { Page } from '@playwright/test';

const BARRIER_PATH = '/__e2e-sent-requests';

/**
 * Resolves once the test has heard of every request the page made before this call.
 *
 * @remarks
 * For an assertion that a request was not sent. Wait for what would have made the page send it first, such as an
 * answer or a busy state, then call this: the page makes one more request, which the test hears after the others. The
 * test answers it itself, so it reaches no server and logs no error.
 */
export async function waitForSentRequests(page: Page): Promise<void> {
	const url = new URL(BARRIER_PATH, page.url()).href;
	await page.route(url, (route) => route.fulfill({ status: 204 }), { times: 1 });
	await Promise.all([page.waitForResponse(url), page.evaluate((barrier) => void fetch(barrier), url)]);
}
