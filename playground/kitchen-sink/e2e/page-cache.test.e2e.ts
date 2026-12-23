import { expect, test } from '../../../e2e/base-test.ts';
import { pageCacheDemo } from '../src/data/page-cache-demo';
import { getPageTestId, getPrimaryLinkTestId } from '../src/data/primary-links';
import { createPageCacheUrl, invalidatePageCache, readPageCacheCopy } from './page-cache-copy';

test.describe('The page cache under `ecopages dev` @content', () => {
	test('is off, so each request renders the Page again', async ({ request }) => {
		const url = createPageCacheUrl();

		const first = await readPageCacheCopy(request, url);
		const second = await readPageCacheCopy(request, url);

		expect(first).toEqual({ cache: 'DISABLED', renderedAt: expect.any(String) });
		expect(second).toEqual({ cache: 'DISABLED', renderedAt: expect.any(String) });
		expect(second.renderedAt).not.toBe(first.renderedAt);
	});

	test('has nothing to invalidate', async ({ request }) => {
		const response = await invalidatePageCache(request);

		expect(response.status()).toBe(200);
		expect(await response.json()).toEqual({ revalidated: false });
	});

	test('says so when the button cannot invalidate the tag, and lets the visitor try again', async ({ page }) => {
		await page.route(`**${pageCacheDemo.invalidatePath}`, (route) => route.fulfill({ status: 500 }));
		await page.goto(createPageCacheUrl());
		await page.waitForLoadState('load');
		const button = page.getByRole('button', { name: 'Invalidate the tag' });

		await button.click();

		await expect(page.locator('[data-invalidate-status]')).toHaveText('The tag was not invalidated. Try again.');
		await expect(button).toBeEnabled();
	});

	test('does not reload the Page a visitor went to while the tag was being invalidated', async ({ page }) => {
		const { promise: visitorLeft, resolve: release } = Promise.withResolvers<void>();
		await page.route(`**${pageCacheDemo.invalidatePath}`, async (route) => {
			await visitorLeft;
			await route.fulfill({ json: { revalidated: true } });
		});
		await page.goto(createPageCacheUrl());
		await page.waitForLoadState('load');
		await page.getByRole('button', { name: 'Invalidate the tag' }).click();

		await page.getByTestId(getPrimaryLinkTestId('/patterns/guards/')).click();
		await expect(page.getByTestId(getPageTestId('/patterns/guards/'))).toBeVisible();
		await page.evaluate(() => Object.assign(window, { sameDocument: true }));
		const answered = page.waitForResponse((response) => response.url().endsWith(pageCacheDemo.invalidatePath));
		release();
		await (await answered).finished();
		await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));

		expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
	});

	test('still loads a new copy when a visitor uses the button', async ({ page }) => {
		await page.goto(createPageCacheUrl());
		await page.waitForLoadState('load');
		const renderedAt = page.getByTestId('page-cache-rendered-at');
		const first = (await renderedAt.textContent())!;
		const invalidation = page.waitForResponse((response) => response.url().endsWith(pageCacheDemo.invalidatePath));

		await page.getByRole('button', { name: 'Invalidate the tag' }).click();

		expect((await invalidation).status()).toBe(200);
		await expect(renderedAt).not.toHaveText(first);
	});
});
