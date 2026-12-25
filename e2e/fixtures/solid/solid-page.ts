import { expect, type Page } from '@playwright/test';

export async function hydrated(page: Page): Promise<void> {
	await expect(page.locator('eco-solid-root').first()).toBeAttached();
	await expect(page.locator('eco-solid-root:not([data-eco-hydrated])')).toHaveCount(0);
}

export async function expectCounter(page: Page, name: string, from: number): Promise<void> {
	await expect(page.getByTestId(name)).toHaveText(`${name}: ${from}`);
	await page.getByTestId(name).click();
	await expect(page.getByTestId(name)).toHaveText(`${name}: ${from + 1}`);
}

/** Marks the elements of the server, so {@link countReplaced} can count those hydration replaced. */
export const markServerElements = (page: Page) =>
	page.addInitScript(() =>
		document.addEventListener('readystatechange', () => {
			if (document.readyState !== 'interactive') return;
			for (const element of document.querySelectorAll('eco-solid-root *')) Object.assign(element, { kept: true });
		}),
	);

export const countReplaced = (page: Page) =>
	page.evaluate(
		() => [...document.querySelectorAll('eco-solid-root *')].filter((element) => !('kept' in element)).length,
	);
