import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { collectSolidScripts, expectCounter, expectStaticCounter, rootOf } from './solid-page.ts';

test.describe('Solid Pages that do not hydrate', () => {
	test('hydrates the islands of one and of its Layout, and nothing around them', async ({ page }) => {
		const reports = collectReports(page);

		await page.goto('/declared-in-solid/');
		await expect(rootOf(page, 'load')).toHaveAttribute('data-eco-hydrated');

		await expectCounter(page, 'load', 0);
		await expectCounter(page, 'load-in-kita', 0);
		await expectCounter(page, 'load-in-layout', 0);
		await expect(rootOf(page, 'interaction')).not.toHaveAttribute('data-eco-hydrated');
		await page.getByTestId('interaction').click();
		await expect(page.getByTestId('interaction')).toHaveText('interaction: 1');
		await expectStaticCounter(page, 'in-page');
		await expectStaticCounter(page, 'static-in-layout');
		expect(reports).toEqual([]);
	});

	test('sends no Solid with one that has no island', async ({ page }) => {
		const solidScripts = collectSolidScripts(page);

		await page.goto('/no-island/', { waitUntil: 'networkidle' });

		await expectStaticCounter(page, 'alone');
		expect(await solidScripts.read()).toEqual([]);
		expect(await page.content()).not.toContain('_$HY');
	});

	test('puts late content in place', async ({ page }) => {
		const reports = collectReports(page);

		await page.goto('/mixed/');

		await expect(page.getByTestId('badge-late')).toBeVisible();
		await expectCounter(page, 'react-late', 0);
		expect(reports).toEqual([]);
	});
});
