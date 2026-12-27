import { expect } from '@playwright/test';
import { test } from '../../app-fixture';

for (const path of ['/card/', '/declared/']) {
	test(`hydrates the islands of a React Html template around ${path}, in an app with react-router`, async ({
		page,
		app,
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(`${app.url}${path}`);

		await expect(page.getByTestId('html-load')).toHaveAttribute('data-mounts', '1');
		for (const name of ['html-load', 'html-interaction']) {
			await page.getByTestId(name).click();
			await expect(page.getByTestId(name)).toHaveText('1');
			await expect(page.getByTestId(name)).toHaveAttribute('data-mounts', '1');
		}
		expect(errors).toEqual([]);
	});
}

test('keeps what a React Html template renders apart from the Page, also when a link opens the next one', async ({
	page,
	app,
}) => {
	const reports: string[] = [];
	page.on('pageerror', (error) => reports.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') reports.push(message.text());
	});
	await page.goto(`${app.url}/banner/`);
	const toggle = page.getByTestId('html-load');
	await expect(toggle).toHaveAttribute('data-mounts', '1');
	await toggle.click();
	await expect(toggle).toHaveText('1');
	await expect(page.locator('body > eco-foreign-subtree')).toHaveCount(1);
	await page.evaluate(() => Object.assign(window, { sameDocument: true }));

	await page.getByRole('link', { name: 'declared' }).click();

	await expect(page.getByRole('heading', { name: 'declared' })).toBeVisible();
	expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
	await expect(page.getByTestId('page-banner')).toHaveCount(0);
	await expect(page.getByTestId('html-banner')).toHaveCount(1);
	await expect(toggle).toHaveText('1');
	await toggle.click();
	await expect(toggle).toHaveText('2');
	await expect(toggle).toHaveAttribute('data-mounts', '1');
	expect(reports).toEqual([]);
});
