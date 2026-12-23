import { expect, test } from '../../../e2e/app-fixture.ts';
import { pageCacheDemo } from '../src/data/page-cache-demo';
import { createPageCacheUrl, invalidatePageCache, readPageCacheCopy } from './page-cache-copy';

/** Longer than the Page stays fresh, so a poll ends as soon as the copy is stale. */
const STALE_TIMEOUT_MS = (pageCacheDemo.revalidateSeconds + 10) * 1000;

test.describe('The page cache of a built app under `ecopages start`', () => {
	test('serves one copy until it is stale, then the stale copy once more while it renders a new one', async ({
		request,
	}) => {
		const url = createPageCacheUrl();
		const first = await readPageCacheCopy(request, url);
		expect(first).toEqual({ cache: 'MISS', renderedAt: expect.any(String) });
		expect(await readPageCacheCopy(request, url)).toEqual({ cache: 'HIT', renderedAt: first.renderedAt });

		await expect
			.poll(() => readPageCacheCopy(request, url), { timeout: STALE_TIMEOUT_MS })
			.toEqual({ cache: 'STALE', renderedAt: first.renderedAt });

		await expect
			.poll(async () => {
				const { cache, renderedAt } = await readPageCacheCopy(request, url);
				return cache === 'HIT' && renderedAt !== first.renderedAt;
			})
			.toBe(true);
	});

	test('renders every copy with the tag again after the tag is invalidated', async ({ request }) => {
		const urls = [createPageCacheUrl(), createPageCacheUrl()];
		const before = await Promise.all(urls.map((url) => readPageCacheCopy(request, url)));
		expect(await Promise.all(urls.map((url) => readPageCacheCopy(request, url)))).toEqual(
			before.map(({ renderedAt }) => ({ cache: 'HIT', renderedAt })),
		);

		const invalidation = await invalidatePageCache(request);
		expect(await invalidation.json()).toEqual({ revalidated: true });

		for (const [index, url] of urls.entries()) {
			const after = await readPageCacheCopy(request, url);
			expect(after.cache).toBe('MISS');
			expect(after.renderedAt).not.toBe(before[index]!.renderedAt);
		}
	});

	test('shows a new copy when a visitor invalidates the tag with the button', async ({ page }) => {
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
