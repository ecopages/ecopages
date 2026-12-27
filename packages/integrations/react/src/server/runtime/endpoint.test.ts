import {
	anyone,
	composeMiddleware,
	createGuard,
	createMiddleware,
	type ApiHandlerContext,
	type GuardStage,
} from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { serverFunction } from '../index.ts';
import type { ServerFunctionOptions } from '../types.ts';
import { createServerFunctionRoute, type CallLifetime } from './endpoint.ts';
import type { ServerFunctionsOptions } from './function-limits.ts';
import type { FlightRuntime } from './flight-server.ts';
import { getServerFunctionDefinition, setFlightRuntime } from './server-function.ts';

const identity = { id: 'known', name: 'save', file: 'src/save.ts' };
const input = z.object({ name: z.string().min(1) });

type AnyOptions = ServerFunctionOptions<any, any, unknown>;

function setup(options: Partial<AnyOptions> = {}, limits: ServerFunctionsOptions = {}) {
	const handler = vi.fn(options.handler ?? (({ input }) => ({ got: input })));
	const reference = serverFunction({ input, middleware: [anyone], ...options, handler } as AnyOptions, identity);
	const route = createServerFunctionRoute({
		...limits,
		appMaxBodySize: 1024 * 1024,
		find: async (id) => (id === 'known' ? getServerFunctionDefinition(reference) : undefined),
	});
	const call = async (body: unknown, init: { id?: string; headers?: HeadersInit; signal?: AbortSignal } = {}) => {
		const request = new Request('http://app.test/_eco/server/x', {
			method: 'POST',
			body: typeof body === 'string' ? body : JSON.stringify(body),
			headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', ...init.headers },
			signal: init.signal,
		});
		const context = { request, params: { id: init.id ?? 'known' }, locals: {} } as unknown as ApiHandlerContext;
		return { response: await route.handler(context), request };
	};
	return { call, handler, reference, route };
}

const guarded = (guard: GuardStage) => ({ middleware: [createGuard(guard)] });

describe('the server function route', () => {
	it('parses the input and answers with the value', async () => {
		const { call } = setup({ input: z.object({ name: z.string().transform((name) => name.toUpperCase()) }) });
		const { response } = await call({ name: 'a' });
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({ value: { got: { name: 'A' } } });
	});

	it.each<[string, Record<string, string>, number]>([
		['another site', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.test' }, 403],
		['a sibling site', { 'Sec-Fetch-Site': 'same-site', Origin: 'https://www.app.test' }, 403],
		['an origin the app allows', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://admin.test' }, 200],
	])('checks the origin itself, since an app may turn the check of core off: %s', async (_name, headers, status) => {
		const decide = vi.fn<GuardStage>((_context, next) => next());
		const { call, handler, route } = setup(guarded(decide), { allowedOrigins: ['https://admin.test'] });
		expect(route.crossSite).toBe(false);
		expect((await call({ name: 'a' }, { headers })).response.status).toBe(status);
		expect(decide).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
		expect(handler).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
	});

	it.each(['missing', '__proto__', 'constructor'])('answers 404 to the unknown id %s', async (id) => {
		const { call, handler } = setup();
		expect((await call({ name: 'a' }, { id })).response.status).toBe(404);
		expect(handler).not.toHaveBeenCalled();
	});

	it('asks the guard before it reads any of the body', async () => {
		const { call, handler } = setup(guarded(() => new Response(null, { status: 403 })));
		const { response, request } = await call('{ not json');
		expect(response.status).toBe(403);
		expect(request.bodyUsed).toBe(false);
		expect(handler).not.toHaveBeenCalled();
	});

	it('leaves the HttpError of a guard to the app', async () => {
		const { call, handler } = setup(
			guarded(() => {
				throw HttpError.Unauthorized();
			}),
		);
		await expect(call({ name: 'a' })).rejects.toMatchObject({ status: 401 });
		expect(handler).not.toHaveBeenCalled();
	});

	it('gives the handler what the guard provides', async () => {
		const { call } = setup({
			...guarded((_context, next) => next({ user: 'ana' })),
			handler: ({ locals }) => locals,
		});
		expect(await (await call({ name: 'a' })).response.json()).toEqual({ value: { user: 'ana' } });
	});

	const session = createMiddleware((_context, next) => next({ session: null }));
	const guard = createGuard((_context, next) => next());
	it.each<[string, object[], RegExp]>([
		[
			'no guard',
			[session],
			/save \(src\/save\.ts\): everyone who can reach the app could call save.*createGuard\(\).*anyone/,
		],
		['nothing', [], /could call save/],
		['anyone beside a guard', [composeMiddleware(session, guard), anyone], /lists anyone beside a guard/],
	])('refuses at declaration a middleware list with %s', (_name, middleware, message) => {
		expect(() => setup({ middleware: middleware as never })).toThrow(message);
	});

	it.each<[string, object[]]>([
		['a guard inside a composition', [composeMiddleware(session, guard)]],
		['anyone beside plain middleware', [session, anyone]],
	])('accepts %s', async (_name, middleware) => {
		const { call } = setup({ middleware: middleware as never });
		expect((await call({ name: 'a' })).response.status).toBe(200);
	});

	it('refuses a body over the limit by its declared size, and by its real size when none is declared', async () => {
		const decide = vi.fn<GuardStage>((_context, next) => next());
		const { call, handler } = setup(guarded(decide), { maxBodySize: 50 });
		const declared = await call({ name: 'x'.repeat(100) }, { headers: { 'Content-Length': '111' } });
		expect(declared.response.status).toBe(413);
		expect(decide).not.toHaveBeenCalled();
		expect((await call({ name: 'x'.repeat(100) })).response.status).toBe(413);
		expect(handler).not.toHaveBeenCalled();
	});

	it.each(['text/plain', 'application/x-www-form-urlencoded', 'application/jsonp', ''])(
		'answers 415 to a call sent as "%s", before its guard runs',
		async (type) => {
			const decide = vi.fn<GuardStage>((_context, next) => next());
			const { call } = setup(guarded(decide));
			expect((await call({ name: 'a' }, { headers: { 'Content-Type': type } })).response.status).toBe(415);
			expect(decide).not.toHaveBeenCalled();
		},
	);

	it('takes a content type with a charset', async () => {
		const { call } = setup();
		const headers = { 'Content-Type': 'application/json; charset=utf-8' };
		expect((await call({ name: 'a' }, { headers })).response.status).toBe(200);
	});

	it('aborts the signal of the handler when nobody reads its stream to the end', async () => {
		let signal: AbortSignal | undefined;
		const flight = {
			respond: (_value: unknown, lifetime: CallLifetime) => {
				lifetime.leave();
				lifetime.end();
				return new Response('partial');
			},
		};
		const reference = serverFunction(
			{ middleware: [anyone], handler: (context) => void (signal = context.signal) },
			identity,
		);
		setFlightRuntime(reference, flight as unknown as FlightRuntime);
		const route = createServerFunctionRoute({
			appMaxBodySize: 1024,
			find: async () => getServerFunctionDefinition(reference),
		});
		const request = new Request('http://app.test/_eco/server/known', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
		});
		await route.handler({ request, params: { id: 'known' }, locals: {} } as unknown as ApiHandlerContext);
		expect(signal?.aborted).toBe(true);
	});

	it('answers 400 with the issues of an invalid input, and to broken JSON', async () => {
		const { call, handler } = setup();
		const { response } = await call({ name: '' });
		expect(response.status).toBe(400);
		expect((await response.json()).issues[0].path).toEqual(['name']);
		expect((await call('{')).response.status).toBe(400);
		expect(handler).not.toHaveBeenCalled();
	});

	it('leaves the error of a handler to the app', async () => {
		const { call } = setup({
			handler: () => {
				throw new Error('secret');
			},
		});
		await expect(call({ name: 'a' })).rejects.toThrow('secret');
	});

	it('answers 504 and aborts the signal when the handler takes too long', async () => {
		let signal: AbortSignal | undefined;
		const { call } = setup(
			{ handler: (context) => new Promise(() => (signal = context.signal)) },
			{ timeoutMs: 5 },
		);
		await expect(call({ name: 'a' })).rejects.toMatchObject({ status: 504 });
		expect(signal?.aborted).toBe(true);
	});

	it.each<[string, Partial<AnyOptions>]>([
		['middleware', { middleware: [anyone, () => new Promise<Response>(() => undefined)] }],
		['guard', guarded(() => new Promise<Response>(() => undefined))],
	])('answers 504 when its %s never ends', async (_name, options) => {
		const { call, handler } = setup(options, { timeoutMs: 5 });
		await expect(call({ name: 'a' })).rejects.toMatchObject({ status: 504 });
		expect(handler).not.toHaveBeenCalled();
	});

	it('answers 504 when the body never arrives', async () => {
		const { route } = setup({}, { timeoutMs: 5 });
		const request = new Request('http://app.test/_eco/server/known', {
			method: 'POST',
			body: new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode('{')) }),
			headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
			duplex: 'half',
		} as RequestInit);
		const context = { request, params: { id: 'known' }, locals: {} } as unknown as ApiHandlerContext;
		await expect(route.handler(context)).rejects.toMatchObject({ status: 504 });
	});

	const late = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 25));
	it.each<[string, Partial<AnyOptions>]>([
		[
			'middleware',
			{
				middleware: [
					anyone,
					async (_context: unknown, next: () => Promise<Response>) => (await late(0), next()),
				],
			},
		],
		['guard', guarded(async (_context, next) => (await late(0), next()))],
		['schema', { input: z.object({ name: z.string().refine(() => late(true)) }) }],
	])('runs no handler when its %s ends after the caller was told 504', async (_name, options) => {
		const { call, handler } = setup(options, { timeoutMs: 5 });
		await expect(call({ name: 'a' })).rejects.toMatchObject({ status: 504 });
		await late(0);
		await late(0);
		expect(handler).not.toHaveBeenCalled();
	});

	it('starts no later middleware or guard once the call has ended', async () => {
		const second = vi.fn((_context: unknown, next: () => Promise<Response>) => next());
		const decide = vi.fn<GuardStage>((_context, next) => next());
		const first = async (_context: unknown, next: () => Promise<Response>) => (await late(0), next());
		const { call } = setup({ middleware: [first, second, createGuard(decide)] }, { timeoutMs: 5 });
		await expect(call({ name: 'a' })).rejects.toMatchObject({ status: 504 });
		await late(0);
		await late(0);
		expect(second).not.toHaveBeenCalled();
		expect(decide).not.toHaveBeenCalled();
	});

	it.each([
		['/sign-in?next=%2Fa', 'The server redirected the call to /sign-in'],
		['https://login.test/authorize?state=SECRET', 'The server redirected the call to https://login.test'],
	])('answers 403 with the target, without its query, when middleware redirects to %s', async (location, error) => {
		const guard = async () =>
			new Response(null, { status: 302, headers: { Location: location, 'Set-Cookie': 'back=1' } });
		const { call, handler } = setup({ middleware: [createGuard(guard)] });
		const { response } = await call({ name: 'a' });
		expect(response.status).toBe(403);
		expect(response.headers.get('location')).toBeNull();
		expect(response.headers.get('set-cookie')).toBe('back=1');
		expect(await response.json()).toEqual({ error });
		expect(handler).not.toHaveBeenCalled();
	});

	it('refuses a middleware stage listed twice when the function is declared', () => {
		const stage = (_context: unknown, next: () => Promise<Response>) => next();
		expect(() => setup({ middleware: [anyone, stage, stage] })).toThrow(
			/save \(src\/save\.ts\) runs the same middleware stage twice/,
		);
	});

	it('aborts the signal of the handler when the caller leaves', async () => {
		const caller = new AbortController();
		const { call } = setup({
			handler: ({ signal }) =>
				new Promise((resolve) => {
					signal.addEventListener('abort', () => resolve('stopped'));
					caller.abort();
				}),
		});
		expect(await (await call({ name: 'a' }, { signal: caller.signal })).response.json()).toEqual({
			value: 'stopped',
		});
	});

	it.each<[string, Partial<AnyOptions>, string]>([
		['an answer', {}, 'known'],
		['an unknown id', {}, 'missing'],
		['a refusal', guarded(() => new Response(null, { status: 403 })), 'known'],
		['an error', { handler: () => Promise.reject(new Error('failed')) }, 'known'],
	])('keeps no timer and no listener on the request after %s', async (_name, options, id) => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			const { route } = setup(options);
			const request = new Request('http://app.test/_eco/server/x', {
				method: 'POST',
				body: '{"name":"a"}',
				headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
			});
			const added = vi.spyOn(request.signal, 'addEventListener');
			const removed = vi.spyOn(request.signal, 'removeEventListener');
			const context = { request, params: { id }, locals: {} } as unknown as ApiHandlerContext;
			await Promise.resolve(route.handler(context)).catch(() => undefined);
			expect(vi.getTimerCount()).toBe(0);
			expect(added).toHaveBeenCalled();
			for (const [type, listener] of added.mock.calls) expect(removed).toHaveBeenCalledWith(type, listener);
		} finally {
			vi.useRealTimers();
		}
	});

	const cyclic: { self?: unknown } = {};
	cyclic.self = cyclic;
	it.each([
		['a Date', { at: new Date(0) }, /the result\.at is a Date/],
		['a Map', new Map(), /the result is a Map/],
		['NaN', [Number.NaN], /the result\.0 is NaN/],
		['a gap in a list', { list: [1, undefined] }, /the result\.list\.1 is undefined in an array/],
		['a cycle', cyclic, /the result\.self is an object that holds itself/],
	])('refuses to answer with %s, which JSON would change', async (_name, value, message) => {
		const { call } = setup({ handler: () => value });
		await expect(call({ name: 'a' })).rejects.toThrow(message);
	});

	it('refuses a call while the server renders', async () => {
		const { reference } = setup();
		await expect((reference as () => Promise<unknown>)()).rejects.toThrow(/called while the server rendered/);
	});

	it.each([
		['under', 40, 'read'],
		['over', 60, 'refused'],
	])(
		'counts a body sent without its length that a handler reads itself: %s the limit',
		async (_name, size, outcome) => {
			let seen: Request | undefined;
			const read = serverFunction(
				{
					middleware: [anyone],
					handler: async ({ request }) => {
						seen = request;
						return (await request.text()).length;
					},
				},
				identity,
			);
			const route = createServerFunctionRoute({
				maxBodySize: 50,
				appMaxBodySize: 1024,
				find: async () => getServerFunctionDefinition(read),
			});
			const caller = new AbortController();
			const request = new Request('http://app.test/_eco/server/known?a=1', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
				body: new ReadableStream({
					start(controller) {
						controller.enqueue(new Uint8Array(size / 2).fill(97));
						controller.enqueue(new Uint8Array(size / 2).fill(97));
						controller.close();
					},
				}),
				signal: caller.signal,
				duplex: 'half',
			} as RequestInit);
			const answer = route.handler({
				request,
				params: { id: 'known' },
				locals: {},
			} as unknown as ApiHandlerContext);
			if (outcome === 'refused') await expect(answer).rejects.toMatchObject({ status: 413 });
			else expect(await ((await answer) as Response).json()).toEqual({ value: size });
			expect(seen!.url).toBe(request.url);
			expect([...seen!.headers]).toEqual([...request.headers]);
			caller.abort();
			expect(seen!.signal.aborted).toBe(true);
		},
	);
});
