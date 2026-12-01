import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '../../app-fixture';
import { waitForReactHydration } from '../../utils/react-hydration';

/**
 * @remarks
 * The worker's server starts from a copy without a dev cache, and this is the first page it serves, so the visit is
 * cold: the identity package is in no persisted entry and no Browser Script imports it.
 */
test('a cold first visit builds the page packages before its HTML, loads without a reload, and shares one React', async ({
	page,
	request,
	app,
}) => {
	const html = await request.get('/identity');
	expect(html.status()).toBe(200);
	const entries = readFileSync(path.join(app.dir, '.eco', 'dev-vendor-entries.json'), 'utf8');
	expect(entries, 'the page package is in the vendor graph before the HTML is sent').toContain(
		'@ecopages/e2e-browser-identity',
	);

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

	await page.goto('/identity');
	const counter = page.getByTestId('identity-counter');
	await expect(counter).toHaveText('0');
	await waitForReactHydration(counter);
	await counter.click();
	await expect(counter).toHaveText('1');
	/** A reload the server broadcast after a vendor rebuild would arrive within this window. */
	await page.waitForTimeout(1500);

	expect(navigations).toBe(1);
	expect(reactCopies.size).toBe(1);
	await expect(counter).toHaveText('1');
});
