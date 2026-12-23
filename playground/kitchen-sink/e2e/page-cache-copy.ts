import type { APIRequestContext } from '@playwright/test';
import { pageCacheDemo } from '../src/data/page-cache-demo';

/** A URL of the page cache demo no other test or retry uses, since the server keeps one copy for each URL Query. */
export const createPageCacheUrl = () => `${pageCacheDemo.path}?copy=${crypto.randomUUID()}`;

/** Requests the page cache demo, and reads how the cache answered and when that copy was rendered. */
export async function readPageCacheCopy(request: APIRequestContext, url: string) {
	const response = await request.get(url);
	const renderedAt = (await response.text()).match(/<time[^>]*\sdatetime="([^"]+)"/)?.[1];
	return { cache: response.headers()['x-cache'], renderedAt };
}

/** Sends what the button of the page cache demo sends: a request from a page of the same origin. */
export const invalidatePageCache = (request: APIRequestContext) =>
	request.post(pageCacheDemo.invalidatePath, { headers: { 'Sec-Fetch-Site': 'same-origin' } });
