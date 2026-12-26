import type { Page } from '@playwright/test';
import { expect, test } from '../../../e2e/app-fixture.ts';
import { watch } from './helpers';

const refusal = (part: string) =>
	new RegExp(
		`kita-badge\\.kita\\.tsx, a Component of the kitajs Integration, cannot render inside ${part} \\([^)]+\\)`,
	);

const clickOnceHydrated = async (page: Page, click: () => Promise<void>, output: () => string, expected: RegExp) => {
	await expect(async () => {
		await click();
		expect(output()).toMatch(expected);
	}).toPass();
};

/** The cases of another Integration's Components and server components, which development and production both run. */
export function defineForeignComponentCases(): void {
	test('a Component of another Integration fails in a part, with and without an island', async ({ app, request }) => {
		for (const [path, part] of [
			['/foreign-plain/', 'ForeignPlain'],
			['/foreign-island/', 'ForeignWithIsland'],
		] as const) {
			const response = await request.get(path);
			expect(await response.text()).not.toContain('from Kita');
			await expect.poll(() => app.getServerOutput()).toMatch(refusal(part));
		}
	});

	test('a Component of another Integration fails in a refresh and in what a function returns', async ({
		app,
		page,
	}) => {
		await page.goto('/foreign-calls/');
		const output = () => app.getServerOutput();
		await clickOnceHydrated(page, () => page.getByTestId('refresh').click(), output, refusal('ForeignOnRefresh'));
		await page.reload();
		await clickOnceHydrated(
			page,
			() => page.getByRole('button', { name: 'Load a Kita Component' }).click(),
			output,
			refusal('loadForeign'),
		);
	});

	test('a Component of another Integration that the Page passes to a part as children renders', async ({ page }) => {
		const problems = await watch(page);
		await page.goto('/foreign-children/');
		const counter = page.getByTestId('slot-counter');
		await expect(async () => {
			await counter.click();
			await expect(counter).not.toHaveText('Clicked 0 times', { timeout: 200 });
		}).toPass();
		await expect(page.getByTestId('frame').getByTestId('foreign-child')).toHaveText('from Kita');
		expect(problems).toEqual([]);
	});
}
