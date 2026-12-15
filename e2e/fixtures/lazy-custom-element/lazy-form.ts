import { expect, type Page } from '@playwright/test';

/** Opens the Page and waits for the `on:idle` script of the Component whose root is a nested custom element. */
export async function expectIdleScriptLoads(page: Page): Promise<void> {
	await page.goto('/');

	await expect(page.locator('form-host[data-eco-trigger]')).toHaveCount(1);
	await expect(page.locator('#lazy-form-idle-loaded')).toHaveText('Idle script loaded');
}
