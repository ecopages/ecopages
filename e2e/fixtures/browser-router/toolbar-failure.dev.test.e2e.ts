import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Response } from '@playwright/test';
import { ECO_NAVIGATION_COORDINATOR_ID } from '../../../packages/core/src/router/client/navigation-coordinator.ts';
import { test, expect } from '../../app-fixture';

test.use({
	appOptions: {
		source: 'e2e/fixtures/browser-router',
		configFile: 'eco.config.broken-toolbar.ts',
	},
});

test('A toolbar package that fails to build leaves HMR on', async ({ page, app }) => {
	const heading = page.getByRole('heading', { name: 'Home', exact: true });
	await Promise.all([
		page.waitForEvent('console', (message) => message.text().includes('[ecopages] HMR Connected')),
		page.goto('/'),
	]);
	await expect(heading).toBeVisible();
	const output = app.getServerOutput();
	expect(output).toContain('Could not bundle the Dev Toolbar');
	expect(output).toContain('broken-toolbar.mjs');
	expect(output).toContain('PARSE_ERROR');
	await expect(page.locator('script[src*="broken-toolbar"]')).toHaveCount(0);

	const documentLoads: string[] = [];
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) documentLoads.push(frame.url());
	});
	const file = path.join(app.dir, 'src/pages/index.kita.tsx');
	const original = await readFile(file, 'utf8');
	try {
		await writeFile(file, original.replace('<h1>Home</h1>', '<h1>Home after save</h1>'), { flush: true });
		await expect(page.getByRole('heading', { name: 'Home after save', exact: true })).toBeVisible();
		expect(documentLoads).toEqual([]);
	} finally {
		await writeFile(file, original, { flush: true });
	}
});

test('The HMR client and the router load one navigation coordinator', async ({ page }) => {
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
		]),
	);
	const bodies = await Promise.all(vendors.map((response) => response.text()));
	expect(bodies.filter((body) => body.includes(ECO_NAVIGATION_COORDINATOR_ID))).toHaveLength(1);
});
