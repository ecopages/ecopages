import { expect, test } from '../../base-test.ts';
import { watchForDocumentReload } from '../../utils/document-reload';

test.describe('HTML Pages in the browser', () => {
	test('runs Page scripts on a full document load', async ({ page }) => {
		await page.goto('/about');
		await expect(page.locator('my-counter button')).toHaveText('Count: 2');
		await expect(page.locator('main')).toHaveCSS('color', 'rgb(0, 0, 128)');

		await page.goto('/landing');
		await expect(page.locator('main')).toHaveClass('ready');
		await expect(page.locator('main')).toHaveAttribute('data-greeting', 'Bonjour Ecopages');
		await expect(page.locator('main')).toHaveCSS('outline-color', 'rgb(255, 0, 0)');
	});

	test('runs body scripts after browser-router client navigation', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByTestId('home')).toBeVisible();
		const expectNoReload = await watchForDocumentReload(page);

		await page.getByTestId('nav-about').click();
		await expect(page.getByTestId('about')).toBeVisible();
		await expect(page.locator('my-counter button')).toHaveText('Count: 2');

		await page.getByTestId('nav-landing').click();
		await expect(page.getByTestId('landing')).toHaveClass('ready');
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

		await expectNoReload();
	});
});
