import { afterEach, describe, expect, test, vi } from 'vitest';
import { getJson, postCartChange } from './store-api.ts';

function fakeFetch(body: unknown, status = 200) {
	const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json(body, { status }));
	vi.stubGlobal('fetch', fetch);
	return fetch;
}

describe('store API', () => {
	afterEach(() => vi.unstubAllGlobals());

	test('a refusal from the store comes back as its error', async () => {
		fakeFetch({ error: 'Your cart is full.' }, 409);

		expect(await postCartChange('/cart/add', { variantId: '1:oak', quantity: 1 })).toEqual({
			error: 'Your cart is full.',
		});
	});

	test('a cart change posts the same form fields the page forms send', async () => {
		const fetch = fakeFetch({ itemCount: 2, lines: [], subtotal: '$0.00' });

		await postCartChange('/cart/update', { variantId: '7:sand', quantity: 2 });

		const [url, init] = fetch.mock.calls[0]!;
		expect(url).toBe('/cart/update');
		expect(init?.keepalive).toBe(true);
		expect(init?.body).toBeInstanceOf(FormData);
		expect(Object.fromEntries((init!.body as FormData).entries())).toEqual({ variantId: '7:sand', quantity: '2' });
	});

	test('the caller abort signal reaches the request', async () => {
		const fetch = fakeFetch({ itemCount: 0, lines: [], subtotal: '$0.00' });
		const { signal } = new AbortController();

		await getJson('/api/cart', { signal });

		expect(fetch.mock.calls[0]![1]?.signal).toBe(signal);
	});

	test('a cart change cancelled before it is sent never reaches the store', async () => {
		const fetch = fakeFetch({ itemCount: 1, lines: [], subtotal: '$0.00' });

		const result = await postCartChange(
			'/cart/add',
			{ variantId: '7:sand', quantity: 1 },
			{ signal: AbortSignal.abort() },
		);

		expect(fetch).not.toHaveBeenCalled();
		expect(result).toEqual({ error: 'The change was cancelled before it was sent.' });
	});

	test('a cart change cancelled on its way still returns the cart the store answers with', async () => {
		const cart = { itemCount: 1, lines: [], subtotal: '$0.00' };
		const answer = Promise.withResolvers<Response>();
		vi.stubGlobal(
			'fetch',
			vi.fn((_url: string, init?: RequestInit) => {
				init?.signal?.addEventListener('abort', () => answer.reject(init.signal?.reason));
				return answer.promise;
			}),
		);
		const caller = new AbortController();

		const result = postCartChange('/cart/add', { variantId: '7:sand', quantity: 1 }, { signal: caller.signal });
		caller.abort();
		answer.resolve(Response.json(cart));

		expect(await result).toEqual(cart);
	});

	test('an unreachable store and an unreadable answer come back as errors', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			}),
		);
		expect(await getJson('/api/cart')).toEqual({ error: 'The store could not be reached.' });

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('not json', { status: 200 })),
		);
		expect(await getJson('/api/cart')).toEqual({ error: 'The store sent an unreadable answer.' });
	});
});
