import type { Page } from '@playwright/test';
import { expect, test } from '../../base-test.ts';
import { traverseBeforeScriptsRun } from '../../utils/traverse-before-start.ts';
import { SELECTORS, PAGE_COLORS, gotoAndWait } from '../../utils/test-helpers';

async function getSharedChunkProbeResourceCount(page: Page, scriptPath: string): Promise<number> {
	return page.evaluate((pathname) => {
		return performance.getEntriesByType('resource').filter((entry) => new URL(entry.name).pathname === pathname)
			.length;
	}, scriptPath);
}

/**
 * E2E tests for @ecopages/browser-router navigation
 */
test.describe('Browser Router Navigation', () => {
	test.beforeEach(async ({ page }) => {
		await gotoAndWait(page, '/');
	});

	test('index page loads with correct layout', async ({ page }) => {
		await expect(page.locator(SELECTORS.BASE_LAYOUT)).toBeVisible();
		await expect(page.locator(SELECTORS.INDEX_PAGE)).toBeVisible();
		await expect(page.locator('h1')).toHaveText('Home');
	});

	test('index page has correct background color (CSS attached)', async ({ page }) => {
		const bgColor = await page.evaluate(() => {
			return getComputedStyle(document.body).backgroundColor;
		});
		expect(bgColor).toBe(PAGE_COLORS.INDEX);
	});

	test('shows the page of the URL when the visitor goes back or forward before the router starts', async ({
		page,
	}) => {
		await page.click(SELECTORS.LINK_ABOUT);
		await expect(page.locator(SELECTORS.ABOUT_PAGE)).toBeVisible();

		await traverseBeforeScriptsRun(page, 'back');
		await expect(page).toHaveURL('/');
		await expect(page.locator(SELECTORS.INDEX_PAGE)).toBeVisible();
		await expect(page.locator(SELECTORS.ABOUT_PAGE)).toHaveCount(0);

		await traverseBeforeScriptsRun(page, 'forward');
		await expect(page).toHaveURL('/about/');
		await expect(page.locator(SELECTORS.ABOUT_PAGE)).toBeVisible();
		await expect(page.locator(SELECTORS.INDEX_PAGE)).toHaveCount(0);
	});

	test('navigates to about page', async ({ page }) => {
		await page.click(SELECTORS.LINK_ABOUT);
		await page.waitForURL('**/about/');

		await expect(page.locator(SELECTORS.ABOUT_PAGE)).toBeVisible();
		await expect(page.locator('h1')).toHaveText('About');
	});

	test('reuses the same shared chunk across navigation without double initialization', async ({ page }) => {
		const observedPage = await page.context().newPage();
		const initLogs: string[] = [];

		observedPage.on('console', (message) => {
			const text = message.text();
			if (text.includes('[e2e-shared-chunk:init]')) {
				initLogs.push(text);
			}
		});

		await gotoAndWait(observedPage, '/');
		const html = observedPage.locator('html');
		const script = observedPage.locator('script[data-eco-script-id="shared-chunk-probe"]');
		const scriptPath = await script.evaluate((element: HTMLScriptElement) => new URL(element.src).pathname);
		await expect(html).toHaveAttribute('data-shared-chunk-init', '1');
		await expect(html).toHaveAttribute('data-shared-chunk-rerun', '0');
		expect(initLogs).toHaveLength(1);
		expect(await getSharedChunkProbeResourceCount(observedPage, scriptPath)).toBe(1);

		await observedPage.click(SELECTORS.LINK_ABOUT);
		await observedPage.waitForURL('**/about/');
		await expect(observedPage.locator(SELECTORS.ABOUT_PAGE)).toBeVisible();
		await expect(html).toHaveAttribute('data-shared-chunk-rerun', '1');
		await expect(html).toHaveAttribute('data-shared-chunk-init', '1');
		await expect(html).toHaveAttribute('data-shared-chunk-pathname', '/about/');
		expect(initLogs).toHaveLength(1);
		expect(await getSharedChunkProbeResourceCount(observedPage, scriptPath)).toBe(1);

		await observedPage.close();
	});

	test('about page has correct background color (CSS attached)', async ({ page }) => {
		await gotoAndWait(page, '/about/');

		const bgColor = await page.evaluate(() => {
			return getComputedStyle(document.body).backgroundColor;
		});
		expect(bgColor).toBe(PAGE_COLORS.ABOUT);
	});

	test("removes the previous page's stylesheet after navigation", async ({ page }) => {
		await gotoAndWait(page, '/about/');
		const aboutStylesheets = await page
			.locator('link[rel="stylesheet"]')
			.evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));

		await page.click(SELECTORS.LINK_HOME);
		await page.waitForURL(/.*\/$/);
		await expect(page.locator(SELECTORS.INDEX_PAGE)).toBeVisible();
		const homeStylesheets = await page
			.locator('link[rel="stylesheet"]')
			.evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
		const aboutOnlyStylesheet = aboutStylesheets.find((href) => !homeStylesheets.includes(href));

		expect(aboutOnlyStylesheet).toBeDefined();
		await expect
			.poll(() =>
				page
					.locator('link[rel="stylesheet"]')
					.evaluateAll(
						(links, stylesheetHref) =>
							links.some((link) => (link as HTMLLinkElement).href === stylesheetHref),
						aboutOnlyStylesheet,
					),
			)
			.toBe(false);
	});

	test('navigates to dynamic post page', async ({ page }) => {
		await page.click(SELECTORS.LINK_POST);
		await page.waitForURL('**/posts/test-post/');

		await expect(page.locator(SELECTORS.POST_PAGE)).toBeVisible();
		await expect(page.locator(SELECTORS.POST_TITLE)).toContainText('test-post');
	});

	test('post page has correct background color (CSS attached)', async ({ page }) => {
		await gotoAndWait(page, '/posts/test-post/');

		const bgColor = await page.evaluate(() => {
			return getComputedStyle(document.body).backgroundColor;
		});
		expect(bgColor).toBe(PAGE_COLORS.POST);
	});

	test('layout is present on all pages', async ({ page }) => {
		await expect(page.locator(SELECTORS.BASE_LAYOUT)).toBeVisible();

		await page.goto('/about/');
		await expect(page.locator(SELECTORS.BASE_LAYOUT)).toBeVisible();

		await page.goto('/posts/test-post/');
		await expect(page.locator(SELECTORS.BASE_LAYOUT)).toBeVisible();
	});

	test('navigation from post back to home works', async ({ page }) => {
		await gotoAndWait(page, '/posts/test-post/');
		await page.click(SELECTORS.LINK_HOME);
		await page.waitForURL(/.*\/$/);

		await expect(page.locator(SELECTORS.INDEX_PAGE)).toBeVisible();
	});

	test('navigates to mdx page', async ({ page }) => {
		await gotoAndWait(page, '/mdx-page/');
		await expect(page.locator(SELECTORS.MDX_CONTENT)).toBeVisible();
	});
});
