import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import {
	collectSolidScripts,
	countReplaced,
	expectCounter,
	expectStaticCounter,
	markServerElements,
	openWithoutSolid,
	rootOf,
} from './solid-page.ts';

test.describe('Declared islands', () => {
	test('hydrates one in a Solid Layout around a Page of another Integration, and nothing around it', async ({
		page,
	}) => {
		const reports = collectReports(page);
		await markServerElements(page);

		await page.goto('/declared/');
		await expect(rootOf(page, 'load-in-layout')).toHaveAttribute('data-eco-hydrated');

		await expectCounter(page, 'load-in-layout', 0);
		await expectStaticCounter(page, 'static-in-layout');
		await expect(page.locator('eco-solid-root')).toHaveCount(1);
		expect(await countReplaced(page)).toBe(0);
		expect(reports).toEqual([]);
	});

	test('renders them in place on a Page that hydrates, except in the children of another Integration', async ({
		page,
	}) => {
		const reports = collectReports(page);

		await page.goto('/declared-in-solid/');
		await expect(rootOf(page, 'load-in-kita')).toHaveAttribute('data-eco-hydrated');

		for (const name of ['static-in-layout', 'load-in-layout', 'in-page', 'load', 'interaction', 'load-in-kita'])
			await expectCounter(page, name, 0);
		await expect(page.locator('eco-solid-root')).toHaveCount(2);
		expect(reports).toEqual([]);
	});

	test('loads one with a trigger, and Solid, when the trigger fires, and keeps the first clicks', async ({
		page,
	}) => {
		const reports = collectReports(page);
		const solidScripts = collectSolidScripts(page);
		await page.goto('/waiting/', { waitUntil: 'networkidle' });
		const button = page.getByTestId('interaction');
		await expect(rootOf(page, 'interaction')).not.toHaveAttribute('data-eco-hydrated');
		expect(await solidScripts.read()).toEqual([]);

		await button.evaluate((element: HTMLElement) => {
			element.click();
			element.click();
		});

		await expect(button).toHaveText('interaction: 2');
		await expect(rootOf(page, 'interaction')).toHaveAttribute('data-eco-hydrated');
		await expect(rootOf(page, 'visible')).not.toHaveAttribute('data-eco-hydrated');

		await page.getByTestId('visible').scrollIntoViewIfNeeded();
		await expect(rootOf(page, 'visible')).toHaveAttribute('data-eco-hydrated');
		await expectCounter(page, 'visible', 0);
		await expectCounter(page, 'interaction', 2);
		expect(reports).toEqual([]);
	});

	test('starts an island that was clicked before the bootstraps loaded', async ({ page }) => {
		const reports = collectReports(page);
		const loadSolid = await openWithoutSolid(page, '/waiting/');
		await page.getByTestId('interaction').click();
		await page.getByTestId('interaction').click();
		loadSolid();

		await expect(page.getByTestId('interaction')).toHaveText('interaction: 2');
		await expect(rootOf(page, 'visible')).not.toHaveAttribute('data-eco-hydrated');
		await expectCounter(page, 'interaction', 2);
		expect(reports).toEqual([]);
	});

	test('sends no Solid to a Page without Solid', async ({ page }) => {
		const solidScripts = collectSolidScripts(page);

		await page.goto('/plain/', { waitUntil: 'networkidle' });

		expect(await solidScripts.read()).toEqual([]);
		expect(await page.content()).not.toContain('_$HY');
	});

	test('hydrates the islands of the Pages that links open in place', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/plain/');
		await page.evaluate(() => Object.assign(window, { sameDocument: true }));

		await page.getByTestId('to-waiting').click();
		await page.getByTestId('interaction').click();
		await expect(page.getByTestId('interaction')).toHaveText('interaction: 1');

		await page.getByTestId('to-declared').click();
		await expect(rootOf(page, 'load-in-layout')).toHaveAttribute('data-eco-hydrated');
		await expectCounter(page, 'load-in-layout', 0);

		await page.getByTestId('to-waiting').click();
		await expect(rootOf(page, 'interaction')).not.toHaveAttribute('data-eco-hydrated');
		await page.getByTestId('interaction').click();
		await expect(page.getByTestId('interaction')).toHaveText('interaction: 1');

		expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
		expect(reports).toEqual([]);
	});
});
