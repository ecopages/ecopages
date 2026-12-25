import { expect, type Page, type Response } from '@playwright/test';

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

/** The root around the element with `testId`. */
export const rootOf = (page: Page, testId: string) =>
	page.locator('eco-solid-root', { has: page.getByTestId(testId) }).last();

/** Clicks the counter `name`, which no root holds, and checks that nothing answers. */
export async function expectStaticCounter(page: Page, name: string): Promise<void> {
	await page.getByTestId(name).click();
	await expect(page.getByTestId(name)).toHaveText(`${name}: 0`);
}

/** The scripts `page` loads from now on that hold Solid, by the name of its global. */
export function collectSolidScripts(page: Page): { read: () => Promise<string[]> } {
	const responses: Response[] = [];
	page.on('response', (response) => {
		if (response.request().resourceType() === 'script') responses.push(response);
	});
	return {
		read: async () => {
			const contents = await Promise.all(responses.map((response) => response.text()));
			return responses.flatMap((response, index) => (contents[index]!.includes('_$HY') ? [response.url()] : []));
		},
	};
}
