import type { Page } from '@playwright/test';
import { expect, test } from '../../base-test.ts';
import { gotoAndWait, waitForPageReady } from '../../utils/test-helpers';

/** Opens the header search with the platform's shortcut once `<docs-search>` has wired it. */
async function openSearch(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		const palette = document.querySelector<Element & { search?: unknown }>('rui-command-palette');
		return typeof palette?.search === 'function';
	});
	await page.keyboard.press('ControlOrMeta+k');
	await expect(page.getByRole('combobox', { name: 'Search docs' })).toBeFocused();
}

/** Follows a link to `href` as a click on the page would, so the client router handles it. */
async function clientNavigate(page: Page, href: string): Promise<void> {
	await page.evaluate((target) => {
		const link = document.createElement('a');
		link.href = target;
		link.id = 'search-e2e-link';
		link.textContent = target;
		document.querySelector('main')?.append(link);
	}, href);
	await page.locator('#search-e2e-link').click();
	await waitForPageReady(page, href);
}

/**
 * The docs and the developer area each have a search index, which the layout of the page names: a search finds the
 * pages of the area it is in, and a client navigation into the other area swaps in that area's palette and index.
 */
test.describe('Docs search', () => {
	test('finds a docs heading from the homepage', async ({ page }) => {
		await gotoAndWait(page, '/');

		await openSearch(page);
		await page.keyboard.type('watching paths');
		await page
			.getByRole('option', { name: /Watching paths/ })
			.first()
			.click();

		await expect(page).toHaveURL(/\/docs\/ecosystem\/file-system\/?#watching-paths$/);
		await expect(page.locator('rui-sidebar#docs-sidebar')).toBeVisible();
	});

	test('does not find a developer page from a docs page, which loads only the docs index', async ({ page }) => {
		const requested: string[] = [];
		page.on('request', (request) => requested.push(new URL(request.url()).pathname));
		await gotoAndWait(page, '/docs/getting-started/introduction');

		await openSearch(page);
		await page.keyboard.type('hmr strategies');
		await expect(page.getByRole('option').first()).toBeVisible();

		await expect(page.getByRole('option', { name: /^Strategies/ })).toHaveCount(0);
		expect(requested).toContain('/search-index.json');
		expect(requested).not.toContain('/dev/search-index.json');
	});

	test('finds a developer page from the developer area, which loads only the developer index', async ({ page }) => {
		const requested: string[] = [];
		page.on('request', (request) => requested.push(new URL(request.url()).pathname));
		await gotoAndWait(page, '/dev/plugin-pipeline');

		await openSearch(page);
		await page.keyboard.type('hmr strategies');
		await page
			.getByRole('option', { name: /^Strategies/ })
			.first()
			.click();

		await expect(page).toHaveURL(/\/dev\/hmr-strategies\/?$/);
		expect(requested).toContain('/dev/search-index.json');
		expect(requested).not.toContain('/search-index.json');
	});

	test('searches the developer pages after a client navigation from the docs, and the docs after one back, each with its own recents', async ({
		page,
	}) => {
		await gotoAndWait(page, '/docs/getting-started/introduction');
		await page.evaluate(() => Object.assign(window, { searchMarker: true }));
		await openSearch(page);
		await page.keyboard.type('watching paths');
		await expect(page.getByRole('option', { name: /Watching paths/ }).first()).toBeVisible();
		await page.keyboard.press('Escape');

		await clientNavigate(page, '/dev/build-pipeline');
		await expect(page.locator('rui-sidebar#dev-sidebar')).toBeVisible();
		await openSearch(page);
		await page.keyboard.type('hmr strategies');
		await page
			.getByRole('option', { name: /^Strategies/ })
			.first()
			.click();

		await expect(page).toHaveURL(/\/dev\/hmr-strategies\/?$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Strategies' })).toBeVisible();
		await openSearch(page);
		await page.keyboard.type('watching paths');
		await expect(page.getByRole('option', { name: /Watching paths/ })).toHaveCount(0);
		await page.keyboard.press('Escape');

		await clientNavigate(page, '/docs/ecosystem/file-system');
		await openSearch(page);
		await expect(page.getByRole('option', { name: /^Strategies/ })).toHaveCount(0);
		await page.keyboard.type('watching paths');
		await expect(page.getByRole('option', { name: /Watching paths/ }).first()).toBeVisible();
		expect(await page.evaluate(() => 'searchMarker' in window)).toBe(true);
	});
});
