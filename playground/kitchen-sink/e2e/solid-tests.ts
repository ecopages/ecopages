import { expect, type Page, type TestType } from '@playwright/test';
import { collectReports } from '../../../e2e/utils/client-reports.ts';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration.ts';
import { getRouteLinkTestId } from '../src/data/primary-links';

/** Waits for the roots that hydrate with the page. */
async function waitForSolidHydration(page: Page): Promise<void> {
	const roots = 'eco-solid-root[data-eco-root-module]';
	await expect(page.locator(roots).first()).toBeAttached();
	await expect(page.locator(`${roots}:not([data-eco-hydrated])`)).toHaveCount(0);
}

/** The assertions that hold for the Solid Pages in development and in a built app. */
export function defineSolidTests(test: TestType<{ page: Page }, object>) {
	test('a Solid Page in a Kita Layout responds, with a counter of every Integration', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/solid-lab/');
		await waitForSolidHydration(page);

		await page.getByRole('searchbox', { name: 'Filter the stations' }).fill('e');
		await expect(page.getByTestId('stations').getByRole('listitem')).toHaveText(['Hase', 'Enoshima']);

		const foreign = page.getByTestId('solid-foreign');
		await waitForReactHydration(foreign.locator('[data-react-inc]'));
		for (const kind of ['kita', 'lit', 'radiant', 'react']) {
			await foreign.locator(`[data-${kind}-inc]`).click();
			await expect(foreign.locator(`[data-${kind}-value]`)).toHaveText('1');
		}
		expect(reports).toEqual([]);
	});

	test('follows a link from a Solid Page to Solid islands on a Kita Page', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/solid-lab/');
		await waitForSolidHydration(page);

		await page.getByTestId(getRouteLinkTestId('/solid-island')).click();
		await expect(page.getByRole('heading', { name: 'Solid islands' })).toBeVisible();
		await waitForSolidHydration(page);

		await page.locator('[data-solid-inc]').first().click();
		await expect(page.locator('[data-solid-value]').first()).toHaveText('3');
		const content = page.getByTestId('solid-disclosure-content');
		await waitForReactHydration(content.locator('[data-react-inc]'));
		await content.locator('[data-react-inc]').click();
		await page.getByTestId('solid-disclosure').getByRole('button', { name: 'Show or hide' }).click();
		await expect(content).toBeHidden();
		await page.getByTestId('solid-disclosure').getByRole('button', { name: 'Show or hide' }).click();
		await expect(content.locator('[data-react-value]')).toHaveText('1');
		await page.getByTestId('solid-waiting').locator('[data-solid-inc]').click();
		await expect(page.getByTestId('solid-waiting').locator('[data-solid-value]')).toHaveText('1');
		expect(reports).toEqual([]);
	});
}
