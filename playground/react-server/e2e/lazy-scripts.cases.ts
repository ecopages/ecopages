import type { Page } from '@playwright/test';
import { expect, test } from '../../../e2e/app-fixture.ts';
import { hydrate, watch } from './helpers';

/** Whether a click on the element `name` shows loads the lazy script of the Component that rendered it. */
async function loadsScript(page: Page, name: string, testId = `lazy-${name}`): Promise<void> {
	const element = page.getByTestId(testId);
	await expect(element).toHaveAttribute('data-eco-trigger', /^eco-trigger-/);
	await element.click();
	await expect
		.poll(() => page.evaluate(() => (window as Window & { lazyScripts?: string[] }).lazyScripts ?? []))
		.toContain(name);
}

const wrapperElements = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll('*')]
			.filter((element) => element.localName.startsWith('eco-'))
			.map((element) => element.localName),
	);

/** The cases of lazy scripts inside server components, which development and production both run. */
export function defineLazyScriptCases(): void {
	test('lazy scripts in a part load after hydration, and after a refresh', async ({ page }) => {
		const problems = await watch(page);
		await page.goto('/lazy-scripts/');
		await hydrate(page);
		await expect(page.getByTestId('lazy-late')).toHaveCount(0);
		await loadsScript(page, 'wrapped');
		await loadsScript(page, 'element');
		await loadsScript(page, 'client', 'stepper-lazy-client');
		await expect(page.getByTestId('stepper-lazy-client')).toHaveText('lazy-client: 1');
		await page.getByTestId('refresh').click();
		await loadsScript(page, 'late');
		await expect(page.getByTestId('stepper-lazy-client')).toHaveText('lazy-client: 1');
		expect(await wrapperElements(page)).not.toContainEqual(expect.stringMatching(/^eco-trigger-root/));
		expect(problems).toEqual([]);
	});

	test('lazy scripts in a part load after a client navigation to its page', async ({ page }) => {
		const problems = await watch(page);
		await page.goto('/control/');
		await hydrate(page);
		await page.getByRole('link', { name: 'Lazy scripts' }).click();
		await page.waitForURL('**/lazy-scripts/');
		await loadsScript(page, 'wrapped');
		await loadsScript(page, 'element');
		await loadsScript(page, 'client', 'stepper-lazy-client');
		expect(problems).toEqual([]);
	});

	test('lazy scripts in what a server function returns load', async ({ page }) => {
		const problems = await watch(page);
		await page.goto('/lazy-scripts/');
		await hydrate(page);
		await page.getByRole('button', { name: 'Load cards with lazy scripts' }).click();
		await loadsScript(page, 'card');
		await loadsScript(page, 'panel');
		await loadsScript(page, 'stepper', 'stepper-lazy-function');
		expect(await wrapperElements(page)).not.toContainEqual(expect.stringMatching(/^eco-trigger-root/));
		expect(problems).toEqual([]);
	});
}
