import type { Page } from '@playwright/test';
import { test, expect } from '../../app-fixture';
import { readBrowserBuild } from './browser-build.dev-helpers';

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
