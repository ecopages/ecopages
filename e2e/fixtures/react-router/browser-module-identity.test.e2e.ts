import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '../../app-fixture';
import { pageRequest } from '../../base-test';
import { BROWSER_BUILD_META } from '../../../packages/core/src/client/navigation-attributes';
import { DEV_BUILD_VERSION_URL } from '../../../packages/core/src/hmr/dev-recovery-events';
import { waitForReactHydration } from '../../utils/react-hydration';

/**
 * @remarks
 * The worker's server starts from a copy without a dev cache, and this is the first page it serves, so the visit is
 * cold: the identity package is in no persisted entry and no Browser Script imports it.
 */
test('a cold first visit builds the page packages before its HTML, loads without a reload, and shares one React', async ({
	page,
	app,
}) => {
	let navigations = 0;
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) navigations += 1;
	});
	const reactCopies = new Set<string>();
	page.on('response', async (response) => {
		if (!new URL(response.url()).pathname.startsWith('/assets/vendors/')) return;
		const body = await response.text().catch(() => '');
		if (body.includes('exports.useState =')) reactCopies.add(response.url());
	});

	const response = await page.goto('/identity');
	expect(response?.status()).toBe(200);
	const entries = readFileSync(path.join(app.dir, '.eco', 'dev-vendor-entries.json'), 'utf8');
	expect(entries, 'the page package is in the vendor graph before the HTML is sent').toContain(
		'@ecopages/e2e-browser-identity',
	);
	const counter = page.getByTestId('identity-counter');
	await expect(counter).toHaveText('0');
	await waitForReactHydration(counter);
	await counter.click();
	await expect(counter).toHaveText('1');
	/**
	 * The server reloads open pages when a vendor rebuild moves the graph to a new version, and a request that needs a
	 * rebuild is answered after it. Once the page's requests are answered, the version it holds shows whether one did.
	 */
	await page.waitForLoadState('networkidle');
	const heldVersion = await page.locator(`meta[name="${BROWSER_BUILD_META}"]`).getAttribute('content');
	expect(await (await pageRequest(page).get(DEV_BUILD_VERSION_URL)).text()).toBe(heldVersion);

	expect(navigations).toBe(1);
	await expect.poll(() => reactCopies.size).toBe(1);
	await expect(counter).toHaveText('1');
});

/**
 * @remarks
 * The fixture prewarms `/docs`, whose layout imports `@tanstack/react-query`, a
 * package no Integration declares and no Browser Script imports, so only the prewarm render can bring it in.
 */
test('devPrewarmPaths builds the packages of a prewarmed Page before anything visits it', async ({ app }) => {
	const entriesFile = path.join(app.dir, '.eco', 'dev-vendor-entries.json');
	const readEntries = () => {
		try {
			return readFileSync(entriesFile, 'utf8');
		} catch {
			return '';
		}
	};

	await expect.poll(readEntries, { timeout: 30_000 }).toContain('@tanstack/react-query');
});
