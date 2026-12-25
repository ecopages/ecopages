import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { pageRequest } from '../../base-test.ts';
import { trackRuntimeErrors } from '../../utils/runtime-error-tracker.ts';

/** Waits until the browser hydrated every Solid root of the Page. */
export async function waitForSolidRoots(page: Page): Promise<void> {
	await expect(page.locator('eco-solid-root').first()).toBeAttached();
	await expect(page.locator('eco-solid-root:not([data-eco-hydrated])')).toHaveCount(0, { timeout: 25_000 });
}

type StreamedPage = {
	path: string;
	/** What the first bytes show in place of the slow content. */
	fallback: string;
	/** The slow content. */
	content: string;
};

/**
 * Declares what every template with streamed Solid Pages does.
 *
 * @remarks
 * The home page is requested before the test follows a link to it, since the first request in development compiles it
 * and encodes its images.
 */
export function describeSolidTemplate({ path, fallback, content }: StreamedPage): void {
	test('a followed link keeps the document, and an unknown path answers 404 with a way home', async ({ page }) => {
		const errors = trackRuntimeErrors(page);

		expect((await pageRequest(page).get('/')).status()).toBe(200);
		await page.goto('/about/');
		await waitForSolidRoots(page);
		await page.evaluate(() => Object.assign(window, { sameDocument: true }));
		await page.locator('header a[href="/"]').first().click();
		await expect(page.locator('h1')).toContainText('Welcome');
		await waitForSolidRoots(page);
		expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
		errors.assertClean();
		expect(errors.consoleErrors).toEqual([]);

		expect((await page.goto('/posts/no-such-page/'))?.status()).toBe(404);
		await expect(page).toHaveTitle(/not found/i);
		await expect(page.getByRole('link', { name: 'Back to the home page' })).toBeVisible();
	});

	test('a Page with slow content shows it, after a fallback in production', async ({ page, appOptions }) => {
		const errors = trackRuntimeErrors(page);

		if (appOptions?.serve !== 'dev') {
			const response = await pageRequest(page).get(path);
			const body = (await response.text()).replace(/<!--.*?-->/gs, '');
			expect(body).toContain(fallback);
			expect(body.indexOf(content)).toBeGreaterThan(body.indexOf(fallback));
		}
		await page.goto(path);
		await expect(page.getByText(content)).toBeVisible();
		await expect(page.getByText(fallback)).toHaveCount(0);
		await waitForSolidRoots(page);

		errors.assertClean();
		expect(errors.consoleErrors).toEqual([]);
	});
}
