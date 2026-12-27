import { expect, type Page, type Response } from '@playwright/test';
import { pageRequest } from '../../base-test.ts';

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

/**
 * The URLs of the Solid bootstraps the document of `path` links, by script id, in document order.
 *
 * @remarks
 * The document names them, since their file names differ between development and production.
 */
export async function readBootstraps(page: Page, path: string): Promise<Map<string, string>> {
	const html = await (await pageRequest(page).get(path)).text();
	const tags = html.match(/<script[^>]* data-eco-script-id="ecopages-solid-[^>]*>/g) ?? [];
	expect(tags).not.toEqual([]);
	return new Map(
		tags.map((tag) => [/ data-eco-script-id="([^"]+)"/.exec(tag)![1]!, / src="([^"?]+)/.exec(tag)![1]!]),
	);
}

/**
 * Opens `path` with `bootstraps` held back, and returns what lets them load.
 *
 * @remarks
 * The scripts of the dev server load: the browser paints nothing before them, so nobody can click earlier.
 */
export async function openHolding(page: Page, path: string, bootstraps: readonly string[]): Promise<() => void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	await page.route(
		({ pathname }) => bootstraps.includes(pathname),
		async (route) => {
			await promise;
			await route.continue();
		},
	);
	await page.goto(path, { waitUntil: 'commit' });
	return resolve;
}

/** Opens `path` with every bootstrap of Solid held back, and returns what lets them load. */
export async function openWithoutSolid(page: Page, path: string): Promise<() => void> {
	return openHolding(page, path, [...(await readBootstraps(page, path)).values()]);
}

/** The scripts `page` loads from now on that hold Solid, by how it reads the data of the server render. */
export function collectSolidScripts(page: Page): { read: () => Promise<string[]> } {
	const responses: Response[] = [];
	page.on('response', (response) => {
		if (response.request().resourceType() === 'script') responses.push(response);
	});
	return {
		read: async () => {
			const contents = await Promise.all(responses.map((response) => response.text()));
			return responses.flatMap((response, index) =>
				contents[index]!.includes('_$HY.r') ? [response.url()] : [],
			);
		},
	};
}
