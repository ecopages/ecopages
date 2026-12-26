import { expect, test } from '../../../e2e/app-fixture.ts';
import { hydrate, watch } from './helpers';

/** The CSS an installed package imports itself, on a plain component, a server component and a client component. */
export function definePackageCssCases(): void {
	test('an installed package brings its own CSS to the page', async ({ page }) => {
		const problems = await watch(page);
		await page.goto('/package-css/');
		await hydrate(page);
		await expect(page.getByTestId('kit-panel')).toHaveCount(2);
		for (const panel of await page.getByTestId('kit-panel').all()) {
			await expect(panel).toHaveCSS('color', 'rgb(10, 20, 30)');
		}
		await expect(page.getByTestId('kit-badge')).toHaveCSS('color', 'rgb(70, 80, 90)');
		const toggle = page.getByTestId('kit-toggle');
		await expect(toggle).toHaveCSS('color', 'rgb(40, 50, 60)');
		await toggle.click();
		await expect(toggle).toHaveText('on');
		expect(problems).toEqual([]);
	});

	test('a client navigation brings the CSS of a package along', async ({ page }) => {
		await page.goto('/');
		await hydrate(page);
		await page.getByRole('link', { name: 'Package CSS' }).click();
		await page.waitForURL('**/package-css/');
		await expect(page.getByTestId('kit-toggle')).toHaveCSS('color', 'rgb(40, 50, 60)');
		await expect(page.getByTestId('kit-panel').first()).toHaveCSS('color', 'rgb(10, 20, 30)');
	});
}
