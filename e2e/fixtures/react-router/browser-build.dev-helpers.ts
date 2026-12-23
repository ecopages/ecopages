import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** The version of the browser build the open document was rendered for. */
export const readBrowserBuild = (page: Page) => page.locator('meta[name="eco-browser-build"]').getAttribute('content');

/** The version of the vendor graph a document rendered now is stamped with. */
export const readBuildOf = async (request: APIRequestContext) =>
	/<meta name="eco-browser-build" content="([^"]+)"/u.exec(
		await (await request.get('/identity/provider')).text(),
	)?.[1];

/**
 * Holds the first request that matches `pattern`, and resolves with the function that lets it continue and returns the
 * status it was answered with.
 */
export async function holdOnce(page: Page, pattern: RegExp) {
	const held = Promise.withResolvers<() => Promise<number | undefined>>();
	let first = true;
	await page.route(pattern, async (route) => {
		if (!first) return route.continue();
		first = false;
		held.resolve(async () => {
			await route.continue();
			return (await route.request().response())?.status();
		});
	});
	return held.promise;
}

/**
 * Requests `/identity`, which moves the vendor graph, and returns the version it moved to.
 *
 * @remarks
 * `/identity/provider` imports only the package root, which the vendor build emits with the package's shared module
 * inlined. `/identity` also imports `./hooks`, so the build that adds it moves the shared module to its own file and
 * changes the root file the first page loaded: the vendor graph moves to a new version.
 *
 * The graph moves once per server, when `/identity` is first requested. Each `browser-build-*.dev` spec therefore holds
 * one test and has a project of its own, whose server starts with a cold vendor graph: a second test on the same
 * server would wait for a move that already happened.
 */
export async function moveVendorGraph(request: APIRequestContext, before: string | undefined) {
	await request.get('/identity');
	const after = await readBuildOf(request);
	expect(after, 'the vendor graph moved while the HMR client script was held').not.toBe(before);
	return after;
}
