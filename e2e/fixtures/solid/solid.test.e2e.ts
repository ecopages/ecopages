import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { watchCspViolations } from '../../utils/csp-violations.ts';

const roots = (page: Page) => page.locator('eco-solid-root');

async function hydrated(page: Page): Promise<void> {
	await expect(roots(page).first()).toBeAttached();
	await expect(page.locator('eco-solid-root:not([data-eco-hydrated])')).toHaveCount(0);
}

async function expectCounter(page: Page, name: string, from: number): Promise<void> {
	await expect(page.getByTestId(name)).toHaveText(`${name}: ${from}`);
	await page.getByTestId(name).click();
	await expect(page.getByTestId(name)).toHaveText(`${name}: ${from + 1}`);
}

/** Marks the elements of the server, so a test can count those hydration replaced. */
const markServerElements = (page: Page) =>
	page.addInitScript(() =>
		document.addEventListener('readystatechange', () => {
			if (document.readyState !== 'interactive') return;
			for (const element of document.querySelectorAll('eco-solid-root *')) Object.assign(element, { kept: true });
		}),
	);

const countReplaced = (page: Page) =>
	page.evaluate(
		() => [...document.querySelectorAll('eco-solid-root *')].filter((element) => !('kept' in element)).length,
	);

test.describe('Finished Solid Pages', () => {
	test('hydrates the server elements in place', async ({ page }) => {
		const reports = collectReports(page);
		await markServerElements(page);

		await page.goto('/finished/');
		await hydrated(page);

		await expect(page.getByTestId('first')).toContainText('first from server </script>');
		await expectCounter(page, 'page-counter', 3);
		for (const name of ['layout-counter', 'first-counter', 'inner-counter']) await expectCounter(page, name, 0);
		expect(await countReplaced(page)).toBe(0);
		expect(reports).toEqual([]);
	});

	test('answers a click made before hydration', async ({ page }) => {
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route(/solid.*\.(?:js|tsx)/, async (route) => {
			await held;
			await route.continue();
		});

		await page.goto('/finished/', { waitUntil: 'commit' });
		await page.getByTestId('page-counter').click();
		await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(0);
		release();

		await expect(page.getByTestId('page-counter')).toHaveText('page-counter: 4');
	});

	test('shows the error content of a failed boundary and leaves the rest working', async ({ page }) => {
		const response = await page.goto('/finished/?failing=1');
		await hydrated(page);

		await expect(page.getByTestId('failing-error')).toBeVisible();
		await expectCounter(page, 'first-counter', 0);
		expect(await response!.text()).not.toContain('service is down');
	});

	test('runs under a policy that allows scripts by nonce', async ({ page }) => {
		const reports = collectReports(page);
		const readViolations = await watchCspViolations(page);

		await page.goto('/nonce/');
		await hydrated(page);

		await expectCounter(page, 'first-counter', 0);
		expect(await readViolations()).toEqual([]);
		expect(reports).toEqual([]);
	});

	test('answers with the status a Page throws', async ({ request }) => {
		const response = await request.get('/missing/');

		expect(response.status()).toBe(404);
		expect(await response.text()).toContain('No such report');
	});
});
