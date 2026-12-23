import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '../../app-fixture';
import { trackHmrBatches, waitForHmrConnected } from '../../utils/hmr';
import { expectMountAnswers, expectSiteServedUnderBasePath } from './base-path.shared.ts';

test.describe("basePath '/sub' under ecopages dev", () => {
	/** The source of each file a test edits, by absolute path. */
	const originals = new Map<string, string>();
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeEach(({ page }) => {
		originals.clear();
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	test.afterEach(() => saveAndAwaitBatch(originals));

	test('serves every page asset under the prefix', async ({ page }) => {
		await expectSiteServedUnderBasePath(page);
	});

	test('answers the mount and API routes', async ({ request }) => {
		await expectMountAnswers(request);
	});

	test('reloads a page under the prefix after its source changes, without a restart', async ({ page, app }) => {
		const pageFile = path.join(app.dir, 'src/pages/about.kita.tsx');
		const original = await readFile(pageFile, 'utf8');
		originals.set(pageFile, original);
		await Promise.all([waitForHmrConnected(page), page.goto('/sub/about/')]);
		await expect(page.getByRole('heading', { name: 'About' })).toBeVisible();

		await writeFile(pageFile, original.replace('<h1>About</h1>', '<h1>About, edited</h1>'), { flush: true });

		await expect(page.getByRole('heading', { name: 'About, edited' })).toBeVisible({ timeout: 15_000 });
		await expect(page).toHaveURL(/\/sub\/about\/$/u);
	});
});
