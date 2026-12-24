import { expect, type Page } from '@playwright/test';
import type { test as appTest } from '../../app-fixture';

/** Collects what a broken page reports: page errors, and console errors and warnings. */
function collectReports(page: Page): string[] {
	const reports: string[] = [];
	page.on('pageerror', (error) => reports.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') reports.push(message.text());
	});
	return reports;
}

async function expectIslandToWork(page: Page, name: string) {
	const button = page.getByTestId(name);
	const before = Number(await button.textContent());
	await expect(async () => {
		await button.click();
		expect(Number(await button.textContent())).toBeGreaterThan(before);
	}).toPass();
}

async function markDocument(page: Page) {
	await page.evaluate(() => Object.assign(window, { sameDocument: true }));
}

async function isSameDocument(page: Page): Promise<boolean> {
	return page.evaluate(() => 'sameDocument' in window);
}

/** @param options.hasReactRouter - Whether the app runs react-router, so React Pages hydrate and link in place. */
export function registerIslandTests(test: typeof appTest, options: { hasReactRouter: boolean }): void {
	test('hydrates the islands inside a Component of another Integration on a React Page', async ({ page, app }) => {
		const reports = collectReports(page);
		await page.goto(`${app.url}/react-page/`);

		await expectIslandToWork(page, 'react-page-first');
		await expectIslandToWork(page, 'react-page-second');
		expect(reports).toEqual([]);
	});

	if (options.hasReactRouter) {
		test('hydrates them on a React Page a link opens in place', async ({ page, app }) => {
			const reports = collectReports(page);
			await page.goto(`${app.url}/react-page/`);
			await expectIslandToWork(page, 'react-page-first');
			await markDocument(page);

			await page.getByRole('link', { name: 'react-next' }).click();

			await expect(page.getByRole('heading', { name: 'react-next' })).toBeVisible();
			await expectIslandToWork(page, 'react-next-first');
			await expectIslandToWork(page, 'react-next-second');
			expect(await isSameDocument(page)).toBe(true);
			expect(reports).toEqual([]);
		});
	}
}
