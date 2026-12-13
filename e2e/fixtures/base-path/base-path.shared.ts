import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from '../../app-fixture';

/**
 * Opens `/sub/`, then `/sub/about/` by its link, then the HTML Page `/sub/plain/`, and asserts that every request the pages made was answered and stayed
 * under the prefix, and that the layout stylesheet, script and public image loaded.
 */
export async function expectSiteServedUnderBasePath(page: Page): Promise<void> {
	const failures: string[] = [];
	const outside: string[] = [];
	page.on('response', (response) => {
		const { pathname } = new URL(response.url());
		if (response.status() >= 400) failures.push(`${response.status()} ${pathname}`);
	});
	page.on('request', (request) => {
		const { pathname } = new URL(request.url());
		const devInternal = /^\/(?:assets\/__eco_dev__|assets\/vendors|_hmr)(?:\/|$)/u.test(pathname);
		if (!pathname.startsWith('/sub/') && !devInternal) outside.push(pathname);
	});

	const headerRuleHits: string[] = [];
	page.on('response', (response) => {
		if (response.headers()['x-site-asset'] === 'yes') headerRuleHits.push(new URL(response.url()).pathname);
	});

	await page.goto('/sub/');
	await expect(page.getByTestId('home-page')).toBeVisible();
	await expect(page.locator('body')).toHaveAttribute('data-layout-script', 'ran');
	await expect(page.locator('body')).toHaveAttribute('data-package-script', 'ran');
	await expect(page.getByTestId('base-layout')).toHaveCSS('color', 'rgb(0, 128, 0)');
	await expect(page.getByTestId('base-layout')).toHaveCSS('background-image', /\/sub\/assets\//u);
	await expect.poll(() => page.getByTestId('logo').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(2);

	await page.getByTestId('link-about').click();
	await expect(page).toHaveURL(/\/sub\/about\/$/u);
	await expect(page.getByTestId('about-page')).toBeVisible();

	await page.goto('/sub/plain/');
	await expect(page.locator('body')).toHaveAttribute('data-plain-script', 'ran');

	expect(failures).toEqual([]);
	expect(outside).toEqual([]);
	expect(headerRuleHits.length).toBeGreaterThan(0);
	expect(headerRuleHits.every((pathname) => pathname.startsWith('/sub/assets/'))).toBe(true);
}

/**
 * Asserts the mount answers around the prefix, that a Page spelled without its trailing slash is redirected to its
 * `'directory'` page path, and that an API handler sees the public URL.
 */
export async function expectMountAnswers(request: APIRequestContext): Promise<void> {
	const bare = await request.get('/sub?x=1', { maxRedirects: 0 });
	expect(bare.status()).toBe(308);
	expect(bare.headers().location).toBe('/sub/?x=1');

	for (const [from, to] of [
		['/sub/about?x=1', '/sub/about/?x=1'],
		['/sub/plain', '/sub/plain/'],
	]) {
		const redirect = await request.get(from!, { maxRedirects: 0 });
		expect([redirect.status(), redirect.headers().location], from).toEqual([308, to]);
	}

	const outside = await request.get('/about');
	expect(outside.status()).toBe(404);
	expect(await outside.text()).toBe('Not Found');

	const missing = await request.get('/sub/missing');
	expect(missing.status()).toBe(404);
	expect(await missing.text()).toContain('404 - Page Not Found');

	const whoami = await request.get('/sub/whoami?x=1');
	const publicUrl = new URL((await whoami.json()).url);
	expect(`${publicUrl.pathname}${publicUrl.search}`).toBe('/sub/whoami?x=1');
}
