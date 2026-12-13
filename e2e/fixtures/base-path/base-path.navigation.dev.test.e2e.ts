import { expect, test } from '../../app-fixture';

test.describe("browser-router navigation under basePath '/sub'", () => {
	test('swaps pages inside the prefix and leaves a link outside it to the browser', async ({ page }) => {
		const documentRequests: string[] = [];
		const outsideRequests: string[] = [];
		page.on('request', (request) => {
			const { pathname } = new URL(request.url());
			if (request.isNavigationRequest()) documentRequests.push(pathname);
			if (pathname === '/') outsideRequests.push(request.isNavigationRequest() ? 'document' : 'fetch');
		});
		await page.goto('/sub/');
		await expect(page.getByTestId('home-page')).toBeVisible();
		await page.evaluate(() => {
			(window as Window & { __sameDocument?: boolean }).__sameDocument = true;
		});

		await page.getByTestId('link-about').click();
		await expect(page.getByTestId('about-page')).toBeVisible();
		await expect(page).toHaveURL(/\/sub\/about\/$/u);
		expect(await page.evaluate(() => (window as Window & { __sameDocument?: boolean }).__sameDocument)).toBe(true);

		await page.getByTestId('link-outside').hover();
		await page.getByTestId('link-outside').click();
		await expect(page.locator('body')).toHaveText('Not Found');
		expect(new URL(page.url()).pathname).toBe('/');
		expect(documentRequests).toEqual(['/sub/', '/']);
		expect(outsideRequests).toEqual(['document']);
	});
});
