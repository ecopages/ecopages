import { describe, expect, it, vi } from 'vitest';
import { ApiRequestPipeline, compileApiRoutes } from './api-request-pipeline.ts';
import type { ApiHandler, RenderContext } from '../../../types/contracts.ts';

const ORIGIN = 'https://shop.example';

function post(headers: Record<string, string>, method = 'POST', body?: BodyInit): Request {
	return new Request(`${ORIGIN}/api/cart`, { method, headers, body });
}

async function run(
	request: Request,
	crossSite?: ApiHandler['crossSite'],
	csrf?: ConstructorParameters<typeof ApiRequestPipeline>[0]['csrf'],
) {
	const terminal = vi.fn(async () => new Response('done'));
	const pipeline = new ApiRequestPipeline({
		getRenderContext: () => ({ render: vi.fn() }) as unknown as RenderContext,
		getCacheService: () => null,
		renderPageFailure: async () => new Response(null, { status: 500 }),
		csrf,
	});
	const response = await pipeline.execute(
		request,
		{},
		{ method: request.method as ApiHandler['method'], path: '/api/cart', crossSite, handler: terminal },
		undefined,
	);
	return { response, reached: terminal.mock.calls.length > 0 };
}

describe('default request origin policy', () => {
	describe('Sec-Fetch-Site', () => {
		it.each([
			['same-origin', true],
			['none', true],
			['same-site', false],
			['cross-site', false],
			['unknown-value', false],
			['', false],
		])('on a POST with %j the handler runs: %s', async (site, allowed) => {
			const { response, reached } = await run(post({ 'sec-fetch-site': site }));

			expect(reached).toBe(allowed);
			expect(response.status).toBe(allowed ? 200 : 403);
		});

		it('trusts Sec-Fetch-Site over a foreign Origin, which a browser cannot send with it', async () => {
			const { reached } = await run(post({ 'sec-fetch-site': 'same-origin', origin: 'https://evil.example' }));

			expect(reached).toBe(true);
		});

		it('refuses a cross-site request even when its Origin matches', async () => {
			const { reached } = await run(post({ 'sec-fetch-site': 'cross-site', origin: ORIGIN }));

			expect(reached).toBe(false);
		});
	});

	describe('Origin fallback, when Sec-Fetch-Site is absent', () => {
		it('allows an Origin equal to the request origin', async () => {
			expect((await run(post({ origin: ORIGIN }))).reached).toBe(true);
		});

		it.each([
			['another host', 'https://evil.example'],
			['a sibling subdomain', 'https://app.shop.example'],
			['another port', 'https://shop.example:8443'],
			['another protocol', 'http://shop.example'],
			['the null origin', 'null'],
			['an empty value', ''],
			['a list', `${ORIGIN}, https://evil.example`],
			['a trailing slash', `${ORIGIN}/`],
		])('refuses %s', async (_label, origin) => {
			const { response, reached } = await run(post({ origin }));

			expect(reached).toBe(false);
			expect(response.status).toBe(403);
		});
	});

	describe('a request with neither header', () => {
		it('is refused on an unsafe method, because only a browser that strips both could be tricked into one', async () => {
			for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
				const { response, reached } = await run(post({}, method));

				expect(reached).toBe(false);
				expect(response.status).toBe(403);
			}
		});

		it('passes when the route allows clients that are not browsers', async () => {
			const { reached } = await run(post({}), 'allow-non-browser');

			expect(reached).toBe(true);
		});

		it('still refuses a browser request from another site on such a route', async () => {
			expect((await run(post({ 'sec-fetch-site': 'cross-site' }), 'allow-non-browser')).reached).toBe(false);
			expect((await run(post({ origin: 'https://evil.example' }), 'allow-non-browser')).reached).toBe(false);
			expect((await run(post({ origin: ORIGIN }), 'allow-non-browser')).reached).toBe(true);
		});
	});

	describe('safe methods', () => {
		it.each(['GET', 'HEAD', 'OPTIONS', 'QUERY'])('lets a cross-site %s through', async (method) => {
			const { reached } = await run(
				post({ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }, method),
			);

			expect(reached).toBe(true);
		});
	});

	it('refuses with 403 before the body is read', async () => {
		const pull = vi.fn();
		const body = new ReadableStream(
			{
				pull(controller) {
					pull();
					controller.enqueue(new TextEncoder().encode('{"a":1}'));
					controller.close();
				},
			},
			{ highWaterMark: 0 },
		);
		const request = new Request(`${ORIGIN}/api/cart`, {
			method: 'POST',
			headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
			body,
			duplex: 'half',
		} as RequestInit);

		const { response } = await run(request);

		expect(response.status).toBe(403);
		expect(request.bodyUsed).toBe(false);
		expect(pull).not.toHaveBeenCalled();
	});

	it('keeps a route with schema.body from reading or validating the body of a refused request', async () => {
		const handler = vi.fn(() => new Response('ok'));
		const middleware = vi.fn((_context, next: () => Promise<Response>) => next());
		const validate = vi.fn((value: unknown) => ({ value }));
		const routes = compileApiRoutes([
			{
				path: '/api/cart',
				method: 'POST',
				middleware: [middleware],
				schema: { body: { '~standard': { version: 1, vendor: 'test', validate } } },
				handler,
			},
		]);
		const pipeline = new ApiRequestPipeline({
			getRenderContext: () => ({ render: vi.fn() }) as unknown as RenderContext,
			getCacheService: () => null,
			renderPageFailure: async () => new Response(null, { status: 500 }),
		});
		const send = (headers: Record<string, string>) =>
			pipeline.tryHandle(
				new Request(`${ORIGIN}/api/cart`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', ...headers },
					body: '{"a":1}',
				}),
				routes,
				undefined,
				undefined,
				['api', 'cart'],
			);

		expect((await send({ 'sec-fetch-site': 'cross-site' }))?.status).toBe(403);
		expect(validate).not.toHaveBeenCalled();
		expect(middleware).not.toHaveBeenCalled();
		expect(handler).not.toHaveBeenCalled();

		expect((await send({ 'sec-fetch-site': 'same-origin' }))?.status).toBe(200);
		expect(validate).toHaveBeenCalledOnce();
	});

	it('allows only explicitly trusted cross-site origins', async () => {
		const trusted = 'https://admin.shop.example';
		const csrf = { trustedOrigins: [trusted] };
		const headers = { 'sec-fetch-site': 'same-site', origin: trusted };
		expect((await run(post(headers), undefined, csrf)).response.status).toBe(200);
		expect((await run(post({ ...headers, origin: `${trusted}:8443` }), undefined, csrf)).response.status).toBe(403);
	});

	it('allows disabling the check per route or for the app', async () => {
		const request = post({ 'sec-fetch-site': 'cross-site' });
		expect((await run(request, false)).response.status).toBe(200);
		expect((await run(request, undefined, false)).response.status).toBe(200);
	});

	it('answers a refusal with a JSON 403 by default', async () => {
		const { response } = await run(post({ 'sec-fetch-site': 'cross-site' }));

		expect(response.status).toBe(403);
		expect(await response.json()).toEqual({ error: 'Cross-origin request refused' });
	});
});
