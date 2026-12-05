import type { Response } from '@playwright/test';
import { ECO_NAVIGATION_COORDINATOR_ID } from '../../../packages/core/src/router/client/navigation-coordinator.ts';
import { test, expect } from '../../app-fixture';

test('The HMR client, the Dev Toolbar and the router load one navigation coordinator', async ({ page }) => {
	const vendors: Response[] = [];
	page.on('response', (response) => {
		if (new URL(response.url()).pathname.startsWith('/assets/vendors/')) vendors.push(response);
	});
	await page.goto('/', { waitUntil: 'load' });
	await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();

	const urls = vendors.map((response) => new URL(response.url()).pathname);
	expect(urls).toEqual(
		expect.arrayContaining([
			expect.stringMatching(/ecopages-core-hmr-client-hmr-runtime\./u),
			expect.stringMatching(/ecopages-browser-router-client\./u),
			expect.stringMatching(/ecopages-dev-toolbar/u),
		]),
	);
	const bodies = await Promise.all(vendors.map((response) => response.text()));
	expect(bodies.filter((body) => body.includes(ECO_NAVIGATION_COORDINATOR_ID))).toHaveLength(1);
});
