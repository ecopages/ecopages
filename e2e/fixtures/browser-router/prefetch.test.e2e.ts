import { expect, freshConnection, test } from '../../base-test.ts';
import { gotoAndWait } from '../../utils/test-helpers';

function trackConsoleWarnings(page: import('@playwright/test').Page, pattern: RegExp) {
	const warnings: string[] = [];
	page.on('console', (message) => {
		if (message.type() !== 'warning') return;
		const text = message.text();
		if (pattern.test(text)) {
			warnings.push(text);
		}
	});
	return warnings;
}

test.describe('Browser Router Prefetch', () => {
	test('should prefetch stylesheets along with HTML', async ({ page }) => {
		const destinationHtml = await (
			await page.request.get('/prefetch/destination?test=eager', freshConnection)
		).text();
		const destinationStylesheets = [...destinationHtml.matchAll(/href="(\/assets\/[a-f0-9]{16}\.css)"/g)].map(
			(match) => match[1],
		);
		expect(destinationStylesheets.length).toBeGreaterThan(0);

		const prefetchedStylesheets = new Set<string>();
		page.on('request', (request) => {
			const pathname = new URL(request.url()).pathname;
			if (destinationStylesheets.includes(pathname)) {
				prefetchedStylesheets.add(pathname);
			}
		});

		await gotoAndWait(page, '/prefetch/');
		await expect.poll(() => prefetchedStylesheets.size).toBe(destinationStylesheets.length);
	});

	test('should not emit unused preload warnings while prefetching future page stylesheets', async ({ page }) => {
		const preloadWarnings = trackConsoleWarnings(page, /preloaded using link preload but not used/i);
		const destinationHtml = await (
			await page.request.get('/prefetch/destination?test=eager', freshConnection)
		).text();
		const destinationStylesheet = destinationHtml.match(/href="(\/assets\/[a-f0-9]{16}\.css)"/)?.[1];
		expect(destinationStylesheet).toBeDefined();

		const stylesheetRequest = page.waitForRequest(
			(request) => new URL(request.url()).pathname === destinationStylesheet,
		);
		await gotoAndWait(page, '/prefetch/');
		await stylesheetRequest;

		await expect(page.locator('link[rel="preload"]')).toHaveCount(0);
		expect(preloadWarnings).toEqual([]);
	});

	test('should warm the high-priority image of a hovered link before the click, and no other image', async ({
		page,
	}) => {
		const preloadWarnings = trackConsoleWarnings(page, /preloaded using link preload but not used/i);
		const requested: string[] = [];
		page.on('request', (request) => {
			const pathname = new URL(request.url()).pathname;
			if (pathname.startsWith('/prefetch-images/')) requested.push(pathname);
		});
		await gotoAndWait(page, '/prefetch/');
		const productDocument = page.waitForRequest(
			(request) => new URL(request.url()).pathname === '/prefetch/product/',
		);

		await page.locator('#link-product').hover();
		await productDocument;

		await expect.poll(() => requested).toEqual(['/prefetch-images/chair.svg']);
		await expect(page).toHaveURL(/\/prefetch\/?$/);
		await expect(page.locator('link[rel="preload"]')).toHaveCount(0);
		expect(preloadWarnings).toEqual([]);
		expect(requested).toEqual(['/prefetch-images/chair.svg']);
	});

	test('should serve the warmed image to the page without a second request', async ({ page }) => {
		const imageRequests: string[] = [];
		page.on('request', (request) => {
			if (new URL(request.url()).pathname === '/prefetch-images/chair.svg') imageRequests.push(request.url());
		});
		await gotoAndWait(page, '/prefetch/');

		await page.locator('#link-product').hover();
		await expect.poll(() => imageRequests.length).toBe(1);
		await page.locator('#link-product').click();
		await expect(page.locator('[data-testid="product-page"]')).toBeVisible();
		await page
			.locator('[data-testid="product-page"] img[fetchpriority="high"]')
			.evaluate((image: HTMLImageElement) => image.decode());

		expect(imageRequests).toHaveLength(1);
	});
});
