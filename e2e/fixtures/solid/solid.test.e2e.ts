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

	test('renders components of lazy on the server and hydrates them in place', async ({ page }) => {
		const reports = collectReports(page);
		await markServerElements(page);

		const response = await page.goto('/lazy/?first');
		await hydrated(page);

		for (const name of ['lazy-counter', 'named-counter', 'nested-counter']) await expectCounter(page, name, 0);
		expect(await countReplaced(page)).toBe(0);
		expect(reports).toEqual([]);
		const html = await response!.text();
		for (const module of ['late-panel', 'named-panel', 'nested-panel']) {
			expect(html).toMatch(new RegExp(`<link rel="modulepreload" href="[^"]*${module}`));
		}
	});

	test('navigates between Pages with components of lazy, and hydrates each in place', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/lazy/?first');
		await hydrated(page);
		await page.evaluate(() => Object.assign(window, { sameDocument: true }));
		await expectCounter(page, 'lazy-counter', 0);

		await page.getByTestId('to-lazy-islands').click();
		await expectCounter(page, 'eager-island-counter', 0);
		await page.goBack();

		await expect(page.getByTestId('named-counter')).toBeVisible();
		await hydrated(page);
		for (const name of ['lazy-counter', 'named-counter', 'nested-counter']) await expectCounter(page, name, 0);
		expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
		expect(reports).toEqual([]);
	});

	test('hydrates an island with a component of lazy, and loads it before its trigger only without one', async ({
		page,
	}) => {
		const reports = collectReports(page);
		await markServerElements(page);

		const response = await page.goto('/lazy-islands/');
		await expectCounter(page, 'eager-island-counter', 0);
		const html = await response!.text();
		expect(html).toMatch(/<link rel="modulepreload" href="[^"]*late-panel/);
		expect(html).not.toMatch(/<link rel="modulepreload" href="[^"]*nested-panel/);

		await page.getByTestId('waiting-island-counter').hover();
		await hydrated(page);

		await expectCounter(page, 'waiting-island-counter', 0);
		expect(await countReplaced(page)).toBe(0);
		expect(reports).toEqual([]);
	});

	test('hydrates components of lazy of a streamed Page, in its shell and in late content, under a nonce', async ({
		page,
	}) => {
		const reports = collectReports(page);
		const readViolations = await watchCspViolations(page);
		await markServerElements(page);

		await page.goto('/lazy-streamed/');
		await hydrated(page);

		await expectCounter(page, 'shell-counter', 0);
		await expectCounter(page, 'late-counter', 0);
		expect(await readViolations()).toEqual([]);
		expect(reports).toEqual([]);
	});

	test('renders a component again in the browser when its lazy comes from another module than solid-js', async ({
		page,
	}) => {
		await markServerElements(page);

		const response = await page.goto('/lazy-unseen/');
		await hydrated(page);

		expect(await response!.text()).toContain('data-testid="lazy-counter"');
		await expect.poll(() => countReplaced(page)).toBe(1);
		await expectCounter(page, 'lazy-counter', 0);
	});

	test('fails a Page that would hydrate a lazy call it cannot read', async ({ request }) => {
		expect((await request.get('/lazy-unreadable/')).status()).toBe(500);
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
