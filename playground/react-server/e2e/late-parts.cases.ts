import type { Page } from '@playwright/test';
import { expect, test } from '../../../e2e/app-fixture.ts';
import { fetchRoute } from '../../../e2e/base-test.ts';
import { hydrate, watch } from './helpers';

/** Clicks the island of each part, which answers only on a hydrated Page. */
async function expectEveryPartToRespond(page: Page): Promise<void> {
	await hydrate(page);
	for (const name of ['first', 'second', 'nested', 'suspense', 'twin']) {
		for (const button of await page.getByTestId(`stepper-${name}`).all()) {
			await button.click();
			await expect(button).toHaveText(`${name}: 1`);
		}
	}
	await expect(page.getByTestId('line-twin')).toHaveCount(2);
	await expect(page.locator('script[type="application/x-eco-flight"]')).toHaveCount(0);
}

/** Server components with components that answer after their `render` returned, in development and production. */
export function defineLatePartCases(): void {
	for (const [path, when] of [
		['/late/', 'before the shell'],
		['/late-streamed/', 'on a streamed page'],
	] as const) {
		test(`parts with late rows ${when} hydrate`, async ({ page }) => {
			const problems = await watch(page);
			await page.goto(path);
			await expectEveryPartToRespond(page);
			expect(problems).toEqual([]);
		});
	}

	test('a page with late rows works after a client navigation', async ({ page }) => {
		const problems = await watch(page);
		await page.goto('/control/');
		await hydrate(page);
		await page.getByRole('link', { name: 'Late lines' }).click();
		await page.waitForURL('**/late/');
		await expectEveryPartToRespond(page);
		expect(problems).toEqual([]);
	});

	test('a page that was cut off says that a part cannot hydrate', async ({ page }) => {
		const problems = await watch(page);
		await page.route('**/late/', async (route) => {
			const response = await fetchRoute(route);
			const html = await response.text();
			const cut = html.replace(
				/<script type="application\/x-eco-flight"[^>]*data-eco-flight-index="1"[^]*?<\/script>/,
				'',
			);
			await route.fulfill({ response, body: cut });
		});
		await page.goto('/late/');
		await expect
			.poll(() => problems.join('\n'))
			.toContain('[ecopages] A server component cannot become interactive');
	});
}
