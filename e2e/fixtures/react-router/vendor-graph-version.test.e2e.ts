import type { Page, Response } from '@playwright/test';
import { test, expect } from '../../app-fixture';
import { waitForReactHydration } from '../../utils/react-hydration';

/**
 * @remarks
 * Each test runs in its own project, so its server starts with a cold vendor graph. `/identity/provider` imports only
 * the package root, which the vendor build emits with the package's shared module inlined. `/identity` also imports
 * `./hooks`, so the build that adds it moves the shared module to its own file and changes the root file a page of
 * the first build already loaded: the vendor graph moves to a new version.
 */
const vendorGraphVersion = (page: Page) => page.locator('meta[name="eco-vendor-graph"]').getAttribute('content');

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
	const loadedVendorFiles = new Map<string, string>();
	const recordVendorFile = async (response: Response) => {
		const { pathname } = new URL(response.url());
		if (pathname.startsWith('/assets/__eco_vendors__'))
			loadedVendorFiles.set(pathname, await response.text().catch(() => ''));
	};
	page.on('response', recordVendorFile);

	await page.goto('/identity/provider');
	await expect(page.getByTestId('identity-link')).toBeVisible();
	page.off('response', recordVendorFile);
	const renderedAt = await vendorGraphVersion(page);
	expect(renderedAt).toBeTruthy();
	expect([...loadedVendorFiles.keys()].length).toBeGreaterThan(0);
	expect(
		[...loadedVendorFiles.keys()].filter(
			(pathname) => !pathname.startsWith(`/assets/__eco_vendors__@${renderedAt}/`),
		),
		'the page loads only files of the version it was rendered at',
	).toEqual([]);

	const rebuilt = await request.get('/identity');
	expect(rebuilt.status()).toBe(200);
	const rebuiltAt = /name="eco-vendor-graph" content="([^"]+)"/.exec(await rebuilt.text())?.[1];
	expect(rebuiltAt).toBeTruthy();
	expect(rebuiltAt).not.toBe(renderedAt);
	const fetchText = (url: string) => page.evaluate(async (target) => (await fetch(target)).text(), url);
	let changedFiles = 0;
	for (const [pathname, body] of loadedVendorFiles) {
		expect(await fetchText(pathname), `${pathname} keeps the bytes of its version`).toBe(body);
		if ((await fetchText(pathname.replace(`@${renderedAt}/`, `@${rebuiltAt}/`))) !== body) changedFiles += 1;
	}
	expect(changedFiles, 'the rebuild changed a file the page holds').toBeGreaterThan(0);
	releaseSocket();

	await expect.poll(() => loads.count).toBe(2);
	await expect.poll(() => vendorGraphVersion(page)).not.toBe(renderedAt);
	await expect(page.getByTestId('identity-link')).toBeVisible();
});

test('a soft navigation to a page of a newer vendor graph becomes a full navigation that shares one React', async ({
	page,
}) => {
	await page.routeWebSocket(/\/_hmr/, () => {});
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});

	await page.goto('/identity/provider');
	const renderedAt = await vendorGraphVersion(page);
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
	expect(await vendorGraphVersion(page)).not.toBe(renderedAt);
	await counter.click();
	await expect(counter).toHaveText('1');
	expect(errors).toEqual([]);
});
