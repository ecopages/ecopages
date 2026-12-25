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
