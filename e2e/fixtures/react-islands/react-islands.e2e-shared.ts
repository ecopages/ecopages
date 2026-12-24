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

/** Checks everything `name`, a Page under a policy, needs its nonce for: its styles, scripts and islands. */
async function expectPolicyPageToWork(page: Page, name: 'policy' | 'policy-next', island: string) {
	const heading = page.getByRole('heading', { name, exact: true });
	await expect(heading).toHaveCSS('letter-spacing', name === 'policy' ? '5px' : '7px');
	await expect(page.locator('html')).toHaveAttribute('data-inline', name);
	await expect(page.locator('html')).toHaveAttribute('data-file', name);
	await expectIslandToWork(page, island);
}

/**
 * Leaves out the one report a `style-src` nonce still causes: a nonce cannot allow the `style` attribute of an island
 * wrapper.
 */
function withoutStyleAttributeReports(reports: string[]): string[] {
	return reports.filter((report) => !report.startsWith('Applying inline style violates'));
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

	for (const policy of ['strict-dynamic', 'nonce', 'style']) {
		test(`runs a Page and the next one under a policy that allows tags by nonce: ${policy}`, async ({
			page,
			app,
		}) => {
			const reports = collectReports(page);
			await page.goto(`${app.url}/policy/?policy=${policy}`);
			await expectPolicyPageToWork(page, 'policy', 'policy-island');
			await markDocument(page);

			await page.getByRole('link', { name: 'policy-next' }).click();

			await expectPolicyPageToWork(page, 'policy-next', 'policy-next-island');
			expect(await isSameDocument(page)).toBe(true);
			expect(withoutStyleAttributeReports(reports)).toEqual([]);
		});

		if (options.hasReactRouter) {
			test(`runs a React Page and the next one under it: ${policy}`, async ({ page, app }) => {
				const reports = collectReports(page);
				await page.goto(`${app.url}/policy-react/?policy=${policy}`);
				await expectPolicyPageToWork(page, 'policy', 'policy-first');
				await markDocument(page);

				await page.getByRole('link', { name: 'policy-next' }).click();

				await expectPolicyPageToWork(page, 'policy-next', 'policy-next-first');
				expect(await isSameDocument(page)).toBe(true);
				expect(withoutStyleAttributeReports(reports)).toEqual([]);
			});
		}
	}

	test('loads a whole document for a link into or out of a policy', async ({ page, app }) => {
		await page.goto(`${app.url}/ids/`);
		await expectIslandToWork(page, 'ids-first');
		await markDocument(page);

		const [intoPolicy] = await Promise.all([
			page.waitForResponse((response) => response.request().isNavigationRequest()),
			page.getByRole('link', { name: 'policy', exact: true }).click(),
		]);

		expect(intoPolicy.headers()['content-security-policy']).toContain("'nonce-");
		await expectPolicyPageToWork(page, 'policy', 'policy-island');
		expect(await isSameDocument(page)).toBe(false);

		await markDocument(page);
		await page.getByRole('link', { name: 'ids', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'ids', exact: true })).toBeVisible();
		await expectIslandToWork(page, 'ids-first');
		expect(await isSameDocument(page)).toBe(false);
	});
}
