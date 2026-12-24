import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { stubBasePath } from '../../utils/base-path.test-utils.ts';
import {
	cacheNavigationHtml,
	clearNavigationHtmlCache,
	fetchNavigationPage,
	getCachedNavigationHtml,
	invalidateNavigationHtml,
	parseNavigationDocument,
} from './navigation-document.ts';
import { REVALIDATE_HEADER } from '../../page-cache/revalidate-header.ts';

afterEach(() => {
	clearNavigationHtmlCache();
	vi.unstubAllGlobals();
});

describe('shared navigation document loading', () => {
	it('checks HTML status, keeps the fragment through redirects, and resolves the incoming base', async () => {
		const response = new Response('<html><head><base href="../assets/"></head><body></body></html>', {
			headers: { 'Content-Type': 'text/html; charset=utf-8' },
		});
		Object.defineProperty(response, 'url', { value: 'https://example.test/docs/current/' });
		const fetchMock = vi.fn(async () => response);
		vi.stubGlobal('fetch', fetchMock);

		const page = await fetchNavigationPage('https://example.test/old/page#install');

		expect(fetchMock).toHaveBeenCalledWith(
			'https://example.test/old/page',
			expect.objectContaining({ headers: expect.objectContaining({ Accept: 'text/html' }) }),
		);
		expect(page?.finalUrl.href).toBe('https://example.test/docs/current/#install');
		expect(page?.document.querySelector('base')?.href).toBe('https://example.test/docs/assets/');
	});

	it('asks for finished HTML, on a prefetch as on a navigation', async () => {
		const fetchMock = vi.fn(
			async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
		);
		vi.stubGlobal('fetch', fetchMock);

		await fetchNavigationPage('https://example.test/prefetched', { prefetch: true, priority: 'low' });
		await fetchNavigationPage('https://example.test/visited');

		for (const url of ['https://example.test/prefetched', 'https://example.test/visited']) {
			expect(fetchMock).toHaveBeenCalledWith(
				url,
				expect.objectContaining({ headers: { Accept: 'text/html', 'x-ecopages-finished-html': '1' } }),
			);
		}
	});

	describe('with a CSP nonce', () => {
		const servePage = (nonce: string | undefined) =>
			vi.stubGlobal('fetch', async () => {
				const tag = nonce ? ` nonce="${nonce}"` : '';
				return new Response(
					`<html><head><script${tag}></script><script></script></head><body>it</body></html>`,
					{
						headers: {
							'Content-Type': 'text/html',
							...(nonce && { 'Content-Security-Policy': `script-src 'nonce-${nonce}' 'strict-dynamic'` }),
						},
					},
				);
			});
		const renderLiveDocument = (nonce: string) => {
			const script = document.createElement('script');
			script.nonce = nonce;
			script.setAttribute('nonce', nonce);
			document.head.append(script);
			onTestFinished(() => script.remove());
		};

		it('gives the tags that carry the nonce of the page the one of the live document', async () => {
			renderLiveDocument('bGl2ZQ==');
			servePage('bmV4dA==');

			const page = await fetchNavigationPage('https://example.test/next');

			const nonces = Array.from(page!.document.querySelectorAll('script'), (script) => script.nonce);
			expect(nonces).toEqual(['bGl2ZQ==', '']);
			expect(page!.html).not.toContain('bmV4dA==');
		});

		it('asks for a full navigation to a page with a policy from a document without one', async () => {
			servePage('bmV4dA==');
			expect(await fetchNavigationPage('https://example.test/next')).toBeNull();
			expect(getCachedNavigationHtml('https://example.test/next')).toBeNull();
		});

		it('asks for a full navigation to a page without a policy from a document with one', async () => {
			renderLiveDocument('bGl2ZQ==');
			servePage(undefined);
			expect(await fetchNavigationPage('https://example.test/next')).toBeNull();
		});
	});

	it('returns null, without caching, for a page that redirects outside the Base Path', async () => {
		stubBasePath('/sub');
		const response = new Response('<html><body>other app</body></html>', {
			headers: { 'Content-Type': 'text/html; charset=utf-8' },
		});
		Object.defineProperty(response, 'url', { value: 'https://example.test/login' });
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => response),
		);

		expect(await fetchNavigationPage('https://example.test/sub/account')).toBeNull();
		expect(getCachedNavigationHtml('https://example.test/sub/account')).toBeNull();
	});

	it('shares cached HTML and the redirect target across router loads', async () => {
		const response = new Response('<html><head></head><body></body></html>', {
			headers: { 'Content-Type': 'text/html' },
		});
		Object.defineProperty(response, 'url', { value: 'https://example.test/docs/' });
		const fetchMock = vi.fn(async () => response);
		vi.stubGlobal('fetch', fetchMock);

		const firstPage = await fetchNavigationPage('https://example.test/old/#one');
		const cachedPage = await fetchNavigationPage('https://example.test/old/#two');

		expect(fetchMock).toHaveBeenCalledOnce();
		expect(firstPage?.finalUrl.href).toBe('https://example.test/docs/#one');
		expect(cachedPage?.finalUrl.href).toBe('https://example.test/docs/#two');
	});

	it('invalidates every requested URL that redirected to the same page', async () => {
		const fetchMock = vi.fn(async () => {
			const response = new Response('<html><head></head><body></body></html>', {
				headers: { 'Content-Type': 'text/html' },
			});
			Object.defineProperty(response, 'url', { value: 'https://example.test/b' });
			return response;
		});
		vi.stubGlobal('fetch', fetchMock);

		await fetchNavigationPage('https://example.test/a');
		invalidateNavigationHtml('https://example.test/b');
		await fetchNavigationPage('https://example.test/a');

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('refetches when the cache is bypassed', async () => {
		const fetchMock = vi.fn(
			async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
		);
		vi.stubGlobal('fetch', fetchMock);

		await fetchNavigationPage('https://example.test/page');
		await fetchNavigationPage('https://example.test/page', { bypassCache: true });

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('passes low fetch priority through for prefetch requests', async () => {
		const response = new Response('<html><head></head><body></body></html>', {
			headers: { 'Content-Type': 'text/html' },
		});
		const fetchMock = vi.fn(async () => response);
		vi.stubGlobal('fetch', fetchMock);

		await fetchNavigationPage('https://example.test/prefetched', { priority: 'low' });

		expect(fetchMock).toHaveBeenCalledWith(
			'https://example.test/prefetched',
			expect.objectContaining({ priority: 'low' }),
		);
	});

	it('rejects non-HTML and non-success responses', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response('missing', { status: 404, headers: { 'Content-Type': 'text/html' } }))
			.mockResolvedValueOnce(new Response('{}', { headers: { 'Content-Type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchMock);

		expect(await fetchNavigationPage('https://example.test/missing')).toBeNull();
		expect(await fetchNavigationPage('https://example.test/data')).toBeNull();
	});

	describe('Cache-Control', () => {
		function htmlResponse(cacheControl: string | null): Response {
			const headers = new Headers({ 'Content-Type': 'text/html' });
			if (cacheControl !== null) headers.set('Cache-Control', cacheControl);
			return new Response('<html><head></head><body></body></html>', { headers });
		}

		it.each([
			'no-store',
			'no-store, must-revalidate',
			'private, no-cache',
			'public, NO-STORE',
			'no-cache',
			'max-age=60,no-store',
		])('fetches a page answered with "%s" again on each navigation', async (cacheControl) => {
			const fetchMock = vi.fn(async () => htmlResponse(cacheControl));
			vi.stubGlobal('fetch', fetchMock);

			await fetchNavigationPage('https://example.test/order');
			expect(getCachedNavigationHtml('https://example.test/order')).toBeNull();
			await fetchNavigationPage('https://example.test/order');

			expect(fetchMock).toHaveBeenCalledTimes(2);
		});

		it.each([
			null,
			'public, max-age=0, must-revalidate',
			'public, max-age=0, s-maxage=60, must-revalidate',
			'private',
			'no-cache="set-cookie"',
			'public, no-cache="set-cookie, authorization", max-age=60',
		])('reuses a page answered with %j', async (cacheControl) => {
			const fetchMock = vi.fn(async () => htmlResponse(cacheControl));
			vi.stubGlobal('fetch', fetchMock);

			await fetchNavigationPage('https://example.test/about');
			await fetchNavigationPage('https://example.test/about');

			expect(fetchMock).toHaveBeenCalledOnce();
		});

		it('drops the copy it holds when the page turns to no-store', async () => {
			const fetchMock = vi
				.fn()
				.mockImplementationOnce(async () => htmlResponse(null))
				.mockImplementation(async () => htmlResponse('no-store'));
			vi.stubGlobal('fetch', fetchMock);

			await fetchNavigationPage('https://example.test/order');
			await fetchNavigationPage('https://example.test/order', { bypassCache: true });

			expect(getCachedNavigationHtml('https://example.test/order')).toBeNull();
		});

		it('drops the copy held under the URL a page redirected from when it turns to no-store', async () => {
			const fetchMock = vi.fn(async () => {
				const response = htmlResponse(fetchMock.mock.calls.length === 1 ? null : 'no-store');
				Object.defineProperty(response, 'url', { value: 'https://example.test/orders/current' });
				return response;
			});
			vi.stubGlobal('fetch', fetchMock);

			await fetchNavigationPage('https://example.test/order');
			await fetchNavigationPage('https://example.test/orders/current', { bypassCache: true });

			expect(getCachedNavigationHtml('https://example.test/order')).toBeNull();
			expect(getCachedNavigationHtml('https://example.test/orders/current')).toBeNull();
		});

		it('fetches a no-store page again whatever fragment the visitor asks for', async () => {
			const fetchMock = vi.fn(async () => htmlResponse('no-store'));
			vi.stubGlobal('fetch', fetchMock);

			await fetchNavigationPage('https://example.test/order#a');
			await fetchNavigationPage('https://example.test/order#b');

			expect(fetchMock).toHaveBeenCalledTimes(2);
		});

		describe('max-age', () => {
			const at = (seconds: number) => vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + seconds * 1000));

			beforeEach(() => {
				vi.useFakeTimers({ toFake: ['Date'] });
				at(0);
			});

			afterEach(() => {
				vi.useRealTimers();
			});

			it('fetches a page again once it is older than its max-age', async () => {
				const fetchMock = vi.fn(async () => htmlResponse('public, max-age=60'));
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/news');
				at(61);
				await fetchNavigationPage('https://example.test/news');

				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('reuses a page that is younger than its max-age', async () => {
				const fetchMock = vi.fn(async () => htmlResponse('public, max-age=60'));
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/news');
				at(10);
				await fetchNavigationPage('https://example.test/news');

				expect(fetchMock).toHaveBeenCalledOnce();
			});

			describe('of a page with a revalidate time, whose s-maxage a CDN removed', () => {
				function stubTimedPage(revalidate: number, age?: number) {
					const fetchMock = vi.fn(async () => {
						const response = htmlResponse('public, max-age=0, must-revalidate');
						response.headers.set(REVALIDATE_HEADER, String(revalidate));
						if (age !== undefined) response.headers.set('Age', String(age));
						return response;
					});
					vi.stubGlobal('fetch', fetchMock);
					return fetchMock;
				}

				it('reuses the page until that time has passed', async () => {
					const fetchMock = stubTimedPage(60);

					await fetchNavigationPage('https://example.test/news');
					at(59);
					await fetchNavigationPage('https://example.test/news');
					expect(fetchMock).toHaveBeenCalledOnce();

					at(61);
					await fetchNavigationPage('https://example.test/news');
					expect(fetchMock).toHaveBeenCalledTimes(2);
				});

				it('counts the Age of a shared cache against that time', async () => {
					const fetchMock = stubTimedPage(60, 50);

					await fetchNavigationPage('https://example.test/news');
					at(11);
					await fetchNavigationPage('https://example.test/news');

					expect(fetchMock).toHaveBeenCalledTimes(2);
				});

				it('does not keep a page whose time is zero', async () => {
					const fetchMock = stubTimedPage(0);

					await fetchNavigationPage('https://example.test/news');
					await fetchNavigationPage('https://example.test/news');

					expect(fetchMock).toHaveBeenCalledTimes(2);
				});
			});

			it('reports an expired copy as missing', async () => {
				vi.stubGlobal(
					'fetch',
					vi.fn(async () => htmlResponse('max-age=60')),
				);

				await fetchNavigationPage('https://example.test/news');
				at(61);

				expect(getCachedNavigationHtml('https://example.test/news')).toBeNull();
			});

			it('measures the age from the latest fetch', async () => {
				const fetchMock = vi.fn(async () => htmlResponse('max-age=60'));
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/news');
				at(61);
				await fetchNavigationPage('https://example.test/news');
				at(100);
				await fetchNavigationPage('https://example.test/news');

				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('expires the redirect target together with the requested URL', async () => {
				const fetchMock = vi.fn(async () => {
					const response = htmlResponse('max-age=60');
					Object.defineProperty(response, 'url', { value: 'https://example.test/news/today' });
					return response;
				});
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/news');
				at(61);
				await fetchNavigationPage('https://example.test/news/today');

				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('keeps reusing a page sent with max-age=0 for the session', async () => {
				const fetchMock = vi.fn(async () => htmlResponse('public, max-age=0, must-revalidate'));
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/about');
				at(86_400);
				await fetchNavigationPage('https://example.test/about');

				expect(fetchMock).toHaveBeenCalledOnce();
			});

			it('ignores s-maxage, which is for shared caches', async () => {
				const fetchMock = vi.fn(async () => htmlResponse('public, s-maxage=10'));
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/about');
				at(61);
				await fetchNavigationPage('https://example.test/about');

				expect(fetchMock).toHaveBeenCalledOnce();
			});

			it('counts the Age of a shared cache against the max-age', async () => {
				const fetchMock = vi.fn(async () => {
					const response = htmlResponse('max-age=60');
					response.headers.set('Age', '50');
					return response;
				});
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/news');
				at(9);
				await fetchNavigationPage('https://example.test/news');
				expect(fetchMock).toHaveBeenCalledOnce();

				at(11);
				await fetchNavigationPage('https://example.test/news');
				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('does not keep a page that arrives with its max-age used up', async () => {
				const fetchMock = vi.fn(async () => {
					const response = htmlResponse('max-age=60');
					response.headers.set('Age', '60');
					return response;
				});
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/news');
				await fetchNavigationPage('https://example.test/news');

				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('keeps reusing a page with no max-age', async () => {
				const fetchMock = vi.fn(async () => htmlResponse('private'));
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage('https://example.test/about');
				at(86_400);
				await fetchNavigationPage('https://example.test/about');

				expect(fetchMock).toHaveBeenCalledOnce();
			});
		});

		describe('a prefetch', () => {
			const href = 'https://example.test/cart';

			it.each(['no-store', 'no-cache', 'no-cache, max-age=60'])(
				'is never served for a page answered with "%s"',
				async (cacheControl) => {
					let visit = 0;
					const fetchMock = vi.fn(async () => {
						visit += 1;
						return new Response(`<html><body>visit ${visit}</body></html>`, {
							headers: { 'Content-Type': 'text/html', 'Cache-Control': cacheControl },
						});
					});
					vi.stubGlobal('fetch', fetchMock);

					await fetchNavigationPage(href, { prefetch: true });
					const page = await fetchNavigationPage(href);

					expect(fetchMock).toHaveBeenCalledTimes(2);
					expect(page?.html).toContain('visit 2');
				},
			);

			it('lets a navigation that starts during a prefetch of a no-store page request it as soon as the prefetch headers forbid reuse', async () => {
				let releaseBody!: () => void;
				const bodyGate = new Promise<void>((resolve) => {
					releaseBody = resolve;
				});
				let visit = 0;
				const fetchMock = vi.fn(async () => {
					visit += 1;
					const current = visit;
					const encoder = new TextEncoder();
					const body = new ReadableStream<Uint8Array>({
						async start(controller) {
							if (current === 1) await bodyGate;
							controller.enqueue(encoder.encode(`<html><body>visit ${current}</body></html>`));
							controller.close();
						},
					});
					return new Response(body, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
					});
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage(href, { prefetch: true });
				await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const page = await fetchNavigationPage(href);
				releaseBody();
				await prefetch;

				expect(page?.html).toContain('visit 2');
				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('lets a navigation that starts during a prefetch of a cacheable page share its response', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				const fetchMock = vi.fn(async () => {
					await gate;
					return htmlResponse('public, max-age=60');
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage(href, { prefetch: true });
				const navigation = fetchNavigationPage(href);
				release();
				await Promise.all([prefetch, navigation]);

				expect(fetchMock).toHaveBeenCalledOnce();
			});

			it('does not make a navigation wait for a low-priority prefetch', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let visit = 0;
				const fetchMock = vi.fn(async () => {
					visit += 1;
					const current = visit;
					if (current === 1) await gate;
					return new Response(`<html><body>visit ${current}</body></html>`, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' },
					});
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage(href, { prefetch: true, priority: 'low' });
				const page = await fetchNavigationPage(href);
				release();
				await prefetch;

				expect(page?.html).toContain('visit 2');
				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('fetches for itself when the prefetch it waited for failed', async () => {
				const fetchMock = vi
					.fn()
					.mockImplementationOnce(async () => {
						throw new TypeError('network down');
					})
					.mockImplementation(async () => htmlResponse('no-store'));
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage(href, { prefetch: true }).catch(() => null);
				const page = await fetchNavigationPage(href);
				await prefetch;

				expect(page?.html).toContain('<body>');
				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('stops waiting for a prefetch when the navigation is aborted', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				vi.stubGlobal(
					'fetch',
					vi.fn(async () => {
						await gate;
						return htmlResponse('no-store');
					}),
				);
				const controller = new AbortController();

				const prefetch = fetchNavigationPage(href, { prefetch: true });
				const navigation = fetchNavigationPage(href, { signal: controller.signal });
				controller.abort();

				await expect(navigation).rejects.toMatchObject({ name: 'AbortError' });
				release();
				await prefetch;
			});

			it('does not keep a prefetched page that arrived with its max-age used up', async () => {
				const fetchMock = vi.fn(async () => {
					const response = htmlResponse('max-age=60');
					response.headers.set('Age', '61');
					return response;
				});
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage(href, { prefetch: true });
				await fetchNavigationPage(href);

				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('keeps a prefetch that redirected from storing over a newer fetch of its final URL', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let visit = 0;
				const fetchMock = vi.fn(async (input: string | URL | Request) => {
					visit += 1;
					const current = visit;
					const isOld = String(input).endsWith('/old');
					if (isOld) await gate;
					const response = new Response(`<html><body>visit ${current}</body></html>`, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' },
					});
					Object.defineProperty(response, 'url', { value: 'https://example.test/new' });
					return response;
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage('https://example.test/old', { prefetch: true });
				await fetchNavigationPage('https://example.test/new', { bypassCache: true });
				release();
				await prefetch;
				const next = await fetchNavigationPage('https://example.test/new');

				expect(next?.html).toContain('visit 2');
			});

			it('does not let a navigation wait for a prefetch that was invalidated while in flight', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let visit = 0;
				const fetchMock = vi.fn(async () => {
					visit += 1;
					const current = visit;
					if (current === 1) await gate;
					return new Response(`<html><body>visit ${current}</body></html>`, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
					});
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage(href, { prefetch: true });
				invalidateNavigationHtml(href);
				const next = await fetchNavigationPage(href);
				release();
				await prefetch;
				const after = await fetchNavigationPage(href);

				expect(next?.html).toContain('visit 2');
				expect(after?.html).toContain('visit 3');
			});

			it('keeps a prefetch from storing over a newer fetch that reached the same page through another URL', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let visit = 0;
				const fetchMock = vi.fn(async (input: string | URL | Request) => {
					visit += 1;
					const current = visit;
					if (String(input).endsWith('/promo')) await gate;
					const response = new Response(`<html><body>visit ${current}</body></html>`, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' },
					});
					Object.defineProperty(response, 'url', { value: 'https://example.test/products' });
					return response;
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage('https://example.test/promo', { prefetch: true });
				await fetchNavigationPage('https://example.test/featured');
				release();
				await prefetch;
				const next = await fetchNavigationPage('https://example.test/products');

				expect(next?.html).toContain('visit 2');
			});

			it('disowns a prefetch of an alias when the page it redirects to is invalidated', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let visit = 0;
				const fetchMock = vi.fn(async () => {
					visit += 1;
					const current = visit;
					if (current === 1) await gate;
					const response = new Response(`<html><body>visit ${current}</body></html>`, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
					});
					Object.defineProperty(response, 'url', { value: 'https://example.test/landing' });
					return response;
				});
				vi.stubGlobal('fetch', fetchMock);
				cacheNavigationHtml('https://example.test/offer', '<html></html>', 'https://example.test/landing');

				const prefetch = fetchNavigationPage('https://example.test/offer', {
					prefetch: true,
					bypassCache: true,
				});
				invalidateNavigationHtml('https://example.test/landing');
				const next = await fetchNavigationPage('https://example.test/offer');
				release();
				await prefetch;

				expect(next?.html).toContain('visit 2');
				expect(fetchMock).toHaveBeenCalledTimes(2);
			});

			it('rejects a navigation that was aborted by the time its prefetch settled, and leaves the copy for the next', async () => {
				const controller = new AbortController();
				let visit = 0;
				const fetchMock = vi.fn(async () => {
					visit += 1;
					return new Response(`<html><body>visit ${visit}</body></html>`, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' },
					});
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage(href, { prefetch: true }).then((page) => {
					controller.abort();
					return page;
				});
				const navigation = fetchNavigationPage(href, { signal: controller.signal });
				await prefetch;

				await expect(navigation).rejects.toMatchObject({ name: 'AbortError' });
				const next = await fetchNavigationPage(href);
				expect(next?.html).toContain('visit 1');
			});

			it('keeps a prefetch that a newer fetch of the URL overtook from storing its older copy', async () => {
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let visit = 0;
				const fetchMock = vi.fn(async () => {
					visit += 1;
					const current = visit;
					if (current === 1) await gate;
					return new Response(`<html><body>visit ${current}</body></html>`, {
						headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
					});
				});
				vi.stubGlobal('fetch', fetchMock);

				const prefetch = fetchNavigationPage(href, { prefetch: true });
				await fetchNavigationPage(href, { bypassCache: true });
				release();
				await prefetch;
				const next = await fetchNavigationPage(href);

				expect(next?.html).toContain('visit 3');
			});

			it('stores a cacheable prefetched page as it always did', async () => {
				const fetchMock = vi.fn(async () => htmlResponse('public, max-age=60'));
				vi.stubGlobal('fetch', fetchMock);

				await fetchNavigationPage(href, { prefetch: true });
				await fetchNavigationPage(href);
				await fetchNavigationPage(href);

				expect(fetchMock).toHaveBeenCalledOnce();
			});
		});

		it('stores the page again once its response allows reuse', async () => {
			const fetchMock = vi
				.fn()
				.mockImplementationOnce(async () => htmlResponse('no-store'))
				.mockImplementation(async () => htmlResponse('public, max-age=60'));
			vi.stubGlobal('fetch', fetchMock);

			await fetchNavigationPage('https://example.test/page');
			await fetchNavigationPage('https://example.test/page');
			await fetchNavigationPage('https://example.test/page');

			expect(fetchMock).toHaveBeenCalledTimes(2);
		});
	});

	it('adds a temporary base only when the page has none', () => {
		const document = parseNavigationDocument(
			'<html><head></head><body><a href="child">Child</a></body></html>',
			new URL('https://example.test/docs/'),
		);

		expect(document.querySelector<HTMLBaseElement>('base[data-eco-injected]')?.href).toBe(
			'https://example.test/docs/',
		);
		expect(document.querySelector('a')?.getAttribute('href')).toBe('child');
	});
});
