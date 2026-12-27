import { cacheNavigationHtml, clearNavigationHtmlCache, getCachedNavigationHtml } from '@ecopages/core/client';
import { afterEach, expect, it, vi } from 'vitest';
import { serverFunctionReference } from './browser.ts';
import { postToServer } from './call-server.ts';

afterEach(() => {
	clearNavigationHtmlCache();
	vi.unstubAllGlobals();
});

it.each([
	['is answered', async () => Response.json({ value: 1 })],
	['is refused', async () => new Response('no', { status: 403 })],
	['is cut off', () => Promise.reject(new TypeError('network'))],
])(
	'drops the pages the client routers keep when a call starts, and those fetched before it %s',
	async (_case, answer) => {
		const kept: (string | null)[] = [];
		vi.stubGlobal('fetch', () => {
			kept.push(getCachedNavigationHtml('/orders'));
			cacheNavigationHtml('/orders', 'fetched during the call');
			return answer();
		});
		cacheNavigationHtml('/orders', 'old');

		await serverFunctionReference('id', 'save')({ id: 1 }).catch(() => undefined);

		expect([...kept, getCachedNavigationHtml('/orders')]).toEqual([null, null]);
	},
);

it('keeps them when a server component is rendered again, which changes nothing', async () => {
	vi.stubGlobal('fetch', async () => new Response('output'));
	cacheNavigationHtml('/orders', 'kept');

	await postToServer('id', { page: 2 });

	expect(getCachedNavigationHtml('/orders')).toBe('kept');
});
