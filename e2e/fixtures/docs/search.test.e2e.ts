import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { gotoAndWait } from '../../utils/test-helpers';

/** Opens the header search with the platform's shortcut once `<docs-search>` has wired it. */
async function openSearch(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		const palette = document.querySelector<Element & { search?: unknown }>('rui-command-palette');
		return typeof palette?.search === 'function';
	});
	await page.keyboard.press('ControlOrMeta+k');
	await expect(page.getByRole('combobox', { name: 'Search docs' })).toBeFocused();
}

/**
 * One index covers the docs and the developer area, so a result in either opens its page with the other area's
 * sidebar swapped out, without a document load.
 */
test.describe('Docs search', () => {
	test('finds a developer page from a docs page and opens it in the developer shell', async ({ page }) => {
		await gotoAndWait(page, '/docs/getting-started/introduction');
		await page.evaluate(() => Object.assign(window, { searchMarker: true }));

		await openSearch(page);
		await page.keyboard.type('build pipeline');
		await expect(page.getByRole('group', { name: 'Developers: Build' })).toBeVisible();
		await page
			.getByRole('option', { name: /^Build pipeline/ })
			.first()
			.click();

		await expect(page).toHaveURL(/\/dev\/build-pipeline$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Build pipeline' })).toBeVisible();
		await expect(page.locator('rui-sidebar#dev-sidebar')).toBeVisible();
		await expect(page.locator('rui-sidebar#docs-sidebar')).toHaveCount(0);
		expect(await page.evaluate(() => 'searchMarker' in window)).toBe(true);
	});

	test('finds a docs heading from the homepage', async ({ page }) => {
		await gotoAndWait(page, '/');

		await openSearch(page);
		await page.keyboard.type('watching paths');
		await page
			.getByRole('option', { name: /Watching paths/ })
			.first()
			.click();

		await expect(page).toHaveURL(/\/docs\/ecosystem\/file-system#watching-paths$/);
		await expect(page.locator('rui-sidebar#docs-sidebar')).toBeVisible();
	});
});
