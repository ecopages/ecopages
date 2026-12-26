import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { watchCspViolations } from '../../utils/csp-violations.ts';
import { countReplaced, expectCounter, hydrated, markServerElements } from './solid-page.ts';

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

	test('loads a component of lazy that first shows after hydration', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/lazy/');
		await hydrated(page);

		await page.getByTestId('open').click();

		await expectCounter(page, 'lazy-counter', 0);
		expect(reports).toEqual([]);
	});

	test('fails a Page whose first render has a component of lazy', async ({ request }) => {
		expect((await request.get('/lazy/?first')).status()).toBe(500);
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
