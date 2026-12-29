import type { Page } from '@playwright/test';

/**
 * Reloads the page and goes back or forward while its scripts are still held, so no router hears the `popstate`.
 *
 * @remarks
 * A client navigation must connect the two pages. Then both entries belong to one document, and the browser changes
 * the URL without loading another.
 */
export async function traverseBeforeScriptsRun(page: Page, direction: 'back' | 'forward'): Promise<void> {
	const scripts = Promise.withResolvers<void>();
	const isScript = (url: URL) => /\.(?:js|ts|tsx|mjs)$/u.test(url.pathname);
	await page.route(isScript, async (route) => {
		await scripts.promise;
		await route.continue();
	});
	const left = page.url();
	await page.reload({ waitUntil: 'commit' });
	await page.locator('body > *').first().waitFor({ state: 'attached' });
	await page.evaluate((method) => history[method](), direction);
	await page.waitForURL((url) => url.href !== left, { waitUntil: 'commit' });
	scripts.resolve();
}
