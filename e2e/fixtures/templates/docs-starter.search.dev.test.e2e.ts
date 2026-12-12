import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';

const INTRODUCTION = '/docs/getting-started/introduction';

/** Opens the palette with the platform's shortcut once `<docs-search>` has wired it. */
async function openSearch(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		const palette = document.querySelector<Element & { search?: unknown }>('rui-command-palette');
		return typeof palette?.search === 'function';
	});
	await page.keyboard.press('ControlOrMeta+k');
	await expect(page.getByRole('combobox', { name: 'Search docs' })).toBeFocused();
}

test.describe('docs starter search', () => {
	test('opens with the shortcut, finds a heading and swaps to its section without a full reload', async ({
		page,
	}) => {
		await page.goto(INTRODUCTION);
		await page.evaluate(() => Object.assign(window, { searchMarker: true }));

		await openSearch(page);
		await page.keyboard.type('nested heading');
		const option = page.getByRole('option', { name: /^A nested heading/ });
		await expect(option).toBeVisible();
		await expect(page.getByRole('group', { name: 'Writing content' })).toContainText('A nested heading');
		await option.click();

		await expect(page).toHaveURL(/\/docs\/guides\/writing\/?#a-nested-heading$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Writing content' })).toBeVisible();
		expect(await page.evaluate(() => 'searchMarker' in window)).toBe(true);

		await openSearch(page);
		await expect(page.getByRole('option', { name: /^A nested heading/ })).toBeVisible();
	});

	test('finds a page through a typo, and scrolls to a heading of the current page', async ({ page }) => {
		await page.goto('/docs/guides/writing');
		await page.evaluate(() => Object.assign(window, { searchMarker: true }));

		await openSearch(page);
		await page.keyboard.type('tabls');
		await expect(page.getByRole('option', { name: /^Tables/ })).toBeVisible();
		await page.keyboard.press('Enter');

		await expect(page).toHaveURL(/\/docs\/guides\/writing\/?#tables$/);
		await expect(page.locator('#tables')).toBeInViewport();
		expect(await page.evaluate(() => 'searchMarker' in window)).toBe(true);
	});
});
