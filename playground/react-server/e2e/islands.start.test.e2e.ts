import { expect, test } from '../../../e2e/app-fixture.ts';
import { hydrate, watch } from './helpers';

test('islands in a server part hydrate with a page that hydrates', async ({ page }) => {
	const problems = await watch(page);
	await page.goto('/islands/');
	await hydrate(page);
	for (const name of ['box', 'late']) {
		await page.getByTestId(`stepper-${name}`).click();
		await expect(page.getByTestId(`stepper-${name}`)).toHaveText(`${name}: 1`);
	}
	await expect(page.locator('[data-eco-island]')).toHaveCount(0);
	expect(problems).toEqual([]);
});
