import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';

test('leaves the JSX of the Dev Toolbar, which names another runtime, to that runtime', async ({ page }) => {
	const reports = collectReports(page);

	await page.goto('/');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await expect(page.locator('eco-dev-toolbar').getByRole('button').first()).toBeAttached();
	expect(reports).toEqual([]);
});
