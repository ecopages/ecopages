import { expect, type APIRequestContext } from '@playwright/test';
import { test } from '../../app-fixture.ts';

/**
 * The page cache of a built eco-commerce store under `ecopages start`, without a browser. The token matches
 * `appOptions.env` in `playwright.config.ts`, and the catalog is the generated one, in a local database file.
 */
const REVALIDATE_TOKEN = 'eco-commerce-e2e';

const revalidate = (request: APIRequestContext, tags: string[], token = REVALIDATE_TOKEN) =>
	request.post('/api/revalidate', { headers: { Authorization: `Bearer ${token}` }, data: { tags } });

async function findProductHandles(request: APIRequestContext): Promise<[string, string]> {
	const response = await request.get('/api/products?in=lounge-chairs&pageSize=2');
	const { items } = (await response.json()) as { items: Array<{ handle: string }> };
	expect(items).toHaveLength(2);
	return [items[0]!.handle, items[1]!.handle];
}

/** Requests a product page and reads how the page cache answered. */
async function readCacheStatus(request: APIRequestContext, handle: string): Promise<string | undefined> {
	const response = await request.get(`/products/${handle}/`);
	expect(response.status()).toBe(200);
	return response.headers()['x-cache'];
}

/** Requests each product page twice, so the second answer comes from the cache whatever ran before. */
async function expectToBeCached(request: APIRequestContext, handles: readonly string[]): Promise<void> {
	for (const handle of handles) {
		await readCacheStatus(request, handle);
		expect(await readCacheStatus(request, handle)).toBe('HIT');
	}
}

test('invalidating the tag of one product renders its page again and leaves the other cached', async ({ request }) => {
	const [changed, other] = await findProductHandles(request);
	await expectToBeCached(request, [changed, other]);

	const response = await revalidate(request, [`product:${changed}`]);

	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({ revalidated: true });
	expect(await readCacheStatus(request, changed)).toBe('MISS');
	expect(await readCacheStatus(request, changed)).toBe('HIT');
	expect(await readCacheStatus(request, other)).toBe('HIT');
});

test('invalidating the catalog tag renders every product page again', async ({ request }) => {
	const handles = await findProductHandles(request);
	await expectToBeCached(request, handles);

	expect(await (await revalidate(request, ['catalog'])).json()).toEqual({ revalidated: true });

	for (const handle of handles) expect(await readCacheStatus(request, handle)).toBe('MISS');
});

test('a request with a wrong token is refused and leaves the pages cached', async ({ request }) => {
	const [handle] = await findProductHandles(request);
	await expectToBeCached(request, [handle]);

	const response = await revalidate(request, [`product:${handle}`], 'another-token');

	expect(response.status()).toBe(401);
	expect(await readCacheStatus(request, handle)).toBe('HIT');
});
