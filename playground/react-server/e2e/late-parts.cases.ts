import type { Page } from '@playwright/test';
import { expect, test } from '../../../e2e/app-fixture.ts';
import { fetchRoute } from '../../../e2e/base-test.ts';
import { hydrate, watch } from './helpers';

const MISSING = "[ecopages] Part of a server component's output did not arrive with the page";

/** The Page is interactive around and inside the part, and what the server left out keeps its fallback. */
async function expectFallbackAndControls(page: Page, problems: string[]): Promise<void> {
	await hydrate(page);
	const stepper = page.getByTestId('stepper-timed-out');
	await expect(async () => {
		await stepper.click();
		await expect(stepper).not.toHaveText('timed-out: 0', { timeout: 200 });
	}).toPass();
	await expect(page.getByTestId('timeout-fallback')).toBeVisible();
	await expect(page.locator('body')).toHaveAttribute('data-eco-hydrated', 'true');
	expect(problems.filter((problem) => problem.includes(MISSING))).toHaveLength(1);
	expect(problems.join('\n')).not.toMatch(/#412|Connection closed|Uncaught error in the React Page/);
}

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
		await expect.poll(() => problems.join('\n')).toContain(MISSING);
	});

	/** One test with a tab for each Page, so the run waits out the time limit once. */
	test('the time limit leaves a fallback, and the rest responds', async ({ context }) => {
		const tabs = await Promise.all(
			(
				[
					['/timed-out/', 'Timed out', 'a finished page'],
					['/timed-out-streamed/', 'Timed out, streamed', 'a streamed page'],
				] as const
			).flatMap(([path, link, when]) =>
				[false, true].map(async (navigates) => {
					const page = await context.newPage();
					return { path, link, navigates, page, problems: await watch(page), when };
				}),
			),
		);
		await Promise.all(
			tabs.map(async ({ path, link, navigates, page }) => {
				if (!navigates) return page.goto(path);
				await page.goto('/control/');
				await hydrate(page);
				await page.getByRole('link', { name: link, exact: true }).click();
				await page.waitForURL(`**${path}`, { timeout: 30_000 });
			}),
		);
		for (const { navigates, page, problems, when } of tabs) {
			await test.step(navigates ? `after a client navigation to ${when}` : `on ${when}`, () =>
				expectFallbackAndControls(page, problems),
			);
		}
	});
}
