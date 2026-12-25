import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { watchCspViolations } from '../../utils/csp-violations.ts';

test('hydrates a Page behind middleware in an app where Solid renders the whole document', async ({ page }) => {
	const reports = collectReports(page);
	const readViolations = await watchCspViolations(page);

	const response = await page.goto('/');
	const visit = /data-testid="?visit"?[^>]*>(?:<!--.*?-->)?([\w-]{36})/.exec(await response!.text())![1]!;

	await expect(page).toHaveTitle('Solid & only');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);
	await expect(page.getByTestId('visit')).toHaveText(visit);
	await expect(page.getByTestId('late')).toHaveText('from server');
	await page.getByTestId('count').click();
	await expect(page.getByTestId('count')).toHaveText('count: 1');
	expect(await readViolations()).toEqual([]);
	expect(reports).toEqual([]);
});
