import { test, expect } from '../../app-fixture';
import { waitForReactHydration } from '../../utils/react-hydration';
import { readBrowserBuild } from './browser-build.dev-helpers';

/**
 * The browser's console line for a file the server refused because the document holds an earlier vendor graph. The
 * link prefetch of `/identity` moves the graph while `/identity/provider` is still loading scripts, and the HMR socket
 * that would reload the document is held back here.
 */
const OUTDATED_REFUSAL = /status of 409/u;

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
