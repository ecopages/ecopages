import { expect, test } from '../../../e2e/base-test.ts';
import { getPageTestId, getPrimaryLinkTestId, kitchenSinkShellTestId, primaryLinks } from '../src/data/primary-links';
import { clickByTestId, gotoPathSimple, trackRuntimeErrors } from './test-support';

test.describe('Shell and navigation @content', () => {
	test('renders the overview page, primary navigation, and theme toggle', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPathSimple(page, '/');

		await page.evaluate(() => {
			localStorage.setItem('theme', 'light');
			document.documentElement.removeAttribute('data-theme');
		});

		await expect(page.getByTestId(getPageTestId('/'))).toBeVisible();
		await expect(page.getByTestId(kitchenSinkShellTestId)).toBeVisible();
		for (const { href } of primaryLinks.filter((link) => link.href !== '/')) {
			await expect(page.locator(`main a[href="${href}"]`)).toBeVisible();
		}
		await expect(page.getByTestId(getPrimaryLinkTestId('/explicit/team'))).toBeVisible();

		await expect
			.poll(async () =>
				page.evaluate(
					() =>
						document
							.querySelector('[data-testid="theme-toggle"]')
							?.getAttribute('data-theme-toggle-runtime') ?? '',
				),
			)
			.toBe('dom');

		await clickByTestId(page, 'theme-toggle');
		await expect
			.poll(async () => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
			.toBe('dark');
		await clickByTestId(page, 'theme-toggle');
		await expect
			.poll(async () => page.evaluate(() => document.documentElement.hasAttribute('data-theme')))
			.toBe(false);
		runtime.assertClean();
	});

	test('renders the Kita theme toggle without shipping React @content', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);
		const scriptUrls: string[] = [];
		page.on('request', (request) => {
			if (request.resourceType() === 'script') scriptUrls.push(request.url());
		});

		await gotoPathSimple(page, '/api-lab');

		const toggle = page.getByTestId('theme-toggle');
		await expect(toggle).toHaveAttribute('aria-label', 'Toggle theme');
		await expect(toggle).toHaveAttribute('type', 'button');
		await expect(page.locator('[data-eco-island-integration="react"]')).toHaveCount(0);
		expect(scriptUrls.filter((url) => url.includes('react'))).toEqual([]);

		await page.evaluate(() => localStorage.setItem('theme', 'light'));
		await toggle.click();
		await expect
			.poll(async () => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
			.toBe('dark');
		expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark');
		runtime.assertClean();
	});

	test('covers explicit routes, imperative rendering, catalog routes, and the custom 404', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPathSimple(page, '/explicit/team');
		await expect(page.getByTestId(getPageTestId('/explicit/team'))).toBeVisible();
		await expect(page.getByText('Jules')).toBeVisible();

		await gotoPathSimple(page, '/latest');
		await expect(page.getByTestId(getPageTestId('/latest'))).toBeVisible();

		await gotoPathSimple(page, '/catalog/semantic-html');
		await expect(page.getByTestId(getPageTestId('/catalog/semantic-html'))).toBeVisible();
		await expect(page.getByText('semantic-html')).toBeVisible();

		await gotoPathSimple(page, '/does-not-exist');
		await expect(page.getByTestId(getPageTestId('/does-not-exist'))).toBeVisible();
		runtime.assertClean();
	});

	test('completes a full shell tour across the major playground surfaces', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPathSimple(page, '/');
		await expect(page.getByTestId(getPageTestId('/'))).toBeVisible();

		for (const route of [
			'/images',
			'/transitions',
			'/patterns/middleware',
			'/explicit/team',
			'/latest',
			'/api-lab',
			'/docs',
		]) {
			await gotoPathSimple(page, route);
			await expect(page.getByTestId(getPageTestId(route))).toBeVisible();
		}

		runtime.assertClean();
	});
});
