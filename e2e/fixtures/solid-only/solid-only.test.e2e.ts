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
	await page.getByTestId('layout-count').click();
	await expect(page.getByTestId('layout-count')).toHaveText('layout-count: 1');
	expect(await readViolations()).toEqual([]);
	expect(reports).toEqual([]);
});

test('hydrates a component a workspace package ships uncompiled, without its server code', async ({ page }) => {
	const reports = collectReports(page);
	const scripts: Promise<string>[] = [];
	page.on('response', (response) => {
		if (response.request().resourceType() === 'script') scripts.push(response.text());
	});

	await page.goto('/');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await expect(page.getByTestId('note-length')).toHaveText('27');
	await page.getByTestId('kit-meter').click();
	await expect(page.getByTestId('kit-meter')).toHaveText('kit-meter: 1');
	const code = (await Promise.all(scripts)).join('\n');
	expect(code).toContain('kit-meter');
	expect(code).not.toContain('only-on-the-server');
	expect(reports).toEqual([]);
});
