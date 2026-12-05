import type { Page } from '@playwright/test';
import { test, expect } from '../../app-fixture';
import { waitForReactHydration } from '../../utils/react-hydration';

/**
 * @remarks
 * Each test runs in its own project, so its server starts with a cold vendor graph. `/identity/provider` imports only
 * the package root, which the vendor build emits with the package's shared module inlined. `/identity` also imports
 * `./hooks`, so the build that adds it moves the shared module to its own file and changes the root file a page of
 * the first build already loaded: the vendor graph moves to a new version.
 */
const readBrowserBuild = (page: Page) => page.locator('meta[name="eco-browser-build"]').getAttribute('content');

/**
 * The browser's console line for a file the server refused because the document holds an earlier vendor graph. The
 * link prefetch of `/identity` moves the graph while `/identity/provider` is still loading scripts, and the HMR socket
 * that would reload the document is held back here.
 */
const OUTDATED_REFUSAL = /status of 409/u;

const countDocumentLoads = (page: Page) => {
	const loads = { count: 0 };
	page.on('load', () => {
		loads.count += 1;
	});
	return loads;
};

test('a page whose vendor files were rebuilt before its HMR socket connected reloads on connect', async ({
	page,
	request,
}) => {
	let releaseSocket = () => {};
	const socketReleased = new Promise<void>((resolve) => {
		releaseSocket = resolve;
	});
	let connections = 0;
	await page.routeWebSocket(/\/_hmr/, async (socket) => {
		connections += 1;
		if (connections === 1) await socketReleased;
		socket.connectToServer();
	});
	const loads = countDocumentLoads(page);

	await page.goto('/identity/provider');
	const renderedAt = await readBrowserBuild(page);
	expect(renderedAt).toBeTruthy();
	expect((await request.get('/identity')).status()).toBe(200);
	releaseSocket();

	await expect.poll(() => loads.count).toBe(2);
	await expect.poll(() => readBrowserBuild(page)).not.toBe(renderedAt);
	await expect(page.getByTestId('identity-link')).toBeVisible();
});

test('a soft navigation to a page of a newer browser build becomes a full navigation that shares one React', async ({
	page,
}) => {
	await page.routeWebSocket(/\/_hmr/, () => {});
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error' && !OUTDATED_REFUSAL.test(message.text())) errors.push(message.text());
	});

	await page.goto('/identity/provider');
	const renderedAt = await readBrowserBuild(page);
	await waitForReactHydration(page.getByTestId('identity-link'));
	await page.evaluate(() => {
		(window as Window & { __documentMarker__?: boolean }).__documentMarker__ = true;
	});
	await page.getByTestId('identity-link').click();

	const counter = page.getByTestId('identity-counter');
	await expect(counter).toHaveText('0');
	await waitForReactHydration(counter);
	expect(
		await page.evaluate(() => (window as Window & { __documentMarker__?: boolean }).__documentMarker__),
		'the router loaded the page as a new document',
	).toBeUndefined();
	expect(await readBrowserBuild(page)).not.toBe(renderedAt);
	await counter.click();
	await expect(counter).toHaveText('1');
	expect(errors).toEqual([]);
});
