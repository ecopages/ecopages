import { anyone, createGuard, createMiddleware, type ApiHandlerContext } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { serverComponent, serverFunction } from './index.ts';
import { createServerFunctionRoute } from './runtime/endpoint.ts';
import type { FlightRuntime } from './runtime/flight-server.ts';
import { getServerFunctionDefinition, setFlightRuntime } from './runtime/server-function.ts';

const session = createMiddleware((context, next) => next({ role: context.request.headers.get('x-role') ?? undefined }));

const requireUser = createGuard((context, next) => {
	const user = context.request.headers.get('x-user');
	return user ? next({ user }) : new Response(null, { status: 401 });
});

function setup() {
	const respond = vi.fn(async () => new Response('flight'));
	const check = vi.fn();
	const flight = {
		createPart: () => () => null,
		respond,
	} as Partial<FlightRuntime> as FlightRuntime;
	const Panel = serverComponent(
		{
			input: z.object({ owner: z.string().toLowerCase() }),
			refresh: {
				middleware: [requireUser],
				check: async ({ input, locals }) => {
					check();
					if (input.owner !== locals.user) throw HttpError.Forbidden();
				},
			},
			render: ({ owner }) => owner,
		},
		{ id: 'panel', name: 'Panel', file: 'src/panel.tsx' },
	);
	setFlightRuntime(Panel, flight);
	const route = createServerFunctionRoute({
		appMaxBodySize: 1000,
		find: async () => getServerFunctionDefinition(Panel),
	});
	const refresh = async (headers: Record<string, string>, body: unknown = { owner: 'ANA' }) => {
		const request = new Request('http://localhost/_eco/server/panel', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', ...headers },
			body: JSON.stringify(body),
		});
		const context = { request, params: { id: 'panel' }, locals: {} } as unknown as ApiHandlerContext;
		return ((await route.handler(context)) as Response).status;
	};
	return { refresh, respond, check };
}

describe('serverComponent({ refresh })', () => {
	it('checks the parsed props after the guard, and renders only for a caller both allow', async () => {
		const { refresh, respond, check } = setup();
		expect(await refresh({})).toBe(401);
		expect(await refresh({ 'x-user': 'ana' }, { owner: 1 })).toBe(400);
		expect(check).not.toHaveBeenCalled();
		await expect(refresh({ 'x-user': 'ben' })).rejects.toMatchObject({ status: 403 });
		expect(respond).not.toHaveBeenCalled();
		expect(await refresh({ 'x-user': 'ana' })).toBe(200);
		const [element] = respond.mock.calls[0] as unknown as [{ type: () => Promise<unknown> }];
		expect(await element.type()).toBe('ana');
	});

	const declare = (refresh: object) =>
		serverComponent(
			{ input: z.object({}), refresh: refresh as never, render: () => null },
			{ id: 'panel', name: 'Panel', file: 'src/panel.tsx' },
		);

	it('refuses at declaration a refresh with no guard, and a middleware stage listed twice', () => {
		expect(() => declare({})).toThrow(/Panel \(src\/panel\.tsx\): everyone .* could call Panel/);
		expect(() => declare({ middleware: [session] })).toThrow(/holds no guard/);
		expect(() => declare({ middleware: [requireUser, requireUser] })).toThrow(/same middleware stage twice/);
	});

	it('refuses a guarded refresh that does not say which props a caller may ask for', () => {
		expect(() => declare({ middleware: [requireUser] })).toThrow(
			/The refresh of Panel \(src\/panel\.tsx\) has a guard and no "check".*'any-props'/,
		);
		expect(() => declare({ middleware: [requireUser], check: 'any-props' })).not.toThrow();
		expect(() => declare({ middleware: [anyone] })).not.toThrow();
	});

	it('does not take the false of a check for a yes', async () => {
		const part = declare({ middleware: [anyone], check: () => false });
		const route = createServerFunctionRoute({
			appMaxBodySize: 1000,
			find: async () => getServerFunctionDefinition(part),
		});
		const request = new Request('http://localhost/', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
			body: '{}',
		});
		await expect(route.handler({ request, params: { id: 'panel' }, locals: {} } as never)).rejects.toThrow(
			/The check of Panel \(src\/panel\.tsx\) returned a value/,
		);
	});

	it('types the handler and the check from the middleware, and refuses a result JSON would change', () => {
		const assertOwner = (_id: string): void => undefined;
		const declareTypes = () => {
			serverFunction({
				middleware: [session, requireUser],
				handler: ({ locals }) => {
					const user: string = locals.user;
					// @ts-expect-error No middleware provides it.
					return [user, locals.role, locals.team];
				},
			});
			const middleware = [anyone] as const;
			type Order = { id: string; lines: { name: string; count?: number }[]; note: string | null };
			const order = serverFunction({
				input: z.object({ id: z.string() }),
				middleware,
				handler: async ({ input }): Promise<Order> => ({ id: input.id, lines: [], note: null }),
			});
			const called: Promise<Order> = order({ id: '1' });
			serverFunction({ middleware, handler: () => undefined });
			serverFunction({ middleware, handler: async () => {} });
			const remove = serverFunction({ middleware, handler: async () => null });
			const removed: Promise<null> = remove();
			serverFunction({ middleware, handler: async () => undefined });
			serverFunction({
				middleware,
				handler: async () => {
					throw new Error('refused');
				},
			});
			serverFunction({ middleware, handler: async () => ({ title: 'a', card: createElement('p') }) });
			serverFunction({ middleware, handler: (): ReactNode => null });
			serverFunction({ middleware, handler: () => ({ parsed: JSON.parse('1') }) });
			type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
			type Row = { id: string; settings: Json; tags: readonly string[] | null };
			serverFunction({ middleware, handler: async (): Promise<Json> => null });
			serverFunction({ middleware, handler: async (): Promise<Row[]> => [] });
			serverFunction({ middleware, handler: () => ({ name: 'a', message: 'b' }) });
			serverFunction({ middleware, handler: () => ({ settings: null as Json, card: createElement('p') }) });
			serverFunction({
				middleware,
				handler: ({ signal }) => (signal.aborted ? { ok: false as const, why: 'late' } : { ok: true as const }),
			});
			// @ts-expect-error JSON turns a Date into a string.
			serverFunction({ middleware, handler: () => ({ at: new Date() }) });
			// @ts-expect-error JSON turns a Date into a string, also as the whole result.
			serverFunction({ middleware, handler: async () => new Date() });
			// @ts-expect-error JSON loses what a Map holds, at any depth.
			serverFunction({ middleware, handler: async () => ({ deep: [{ found: new Map<string, number>() }] }) });
			// @ts-expect-error JSON turns a Date into a string, also beside data that is JSON.
			serverFunction({ middleware, handler: () => ({ settings: null as Json, at: new Date() }) });
			// @ts-expect-error JSON turns a URL into a string.
			serverFunction({ middleware, handler: () => new URL('http://localhost/') });
			// @ts-expect-error A function stays on the server.
			serverFunction({ middleware, handler: () => ({ next: () => 1 }) });
			// @ts-expect-error JSON has no bigint.
			serverFunction({ middleware, handler: async () => 1n });
			void called;
			void removed;
			// @ts-expect-error A function names its middleware.
			serverFunction({ handler: () => 1 });
			const plan = serverFunction({ input: z.object({ due: z.date() }), middleware, handler: () => 1 });
			// @ts-expect-error JSON turns a Date into a string.
			void plan({ due: new Date() });
			const rename = serverFunction({ input: z.object({ name: z.string() }), middleware, handler: () => 1 });
			// @ts-expect-error The schema takes a string.
			void rename({ name: new Date() });
			const filter = serverFunction({
				input: z.object({ tag: z.string().optional(), limit: z.number().nullable() }).optional(),
				middleware,
				handler: () => 1,
			});
			void filter(undefined);
			void filter({ limit: null });
			const save = serverFunction({
				input: z.union([z.string(), z.object({ rows: z.array(z.unknown()) })]),
				middleware,
				handler: () => 1,
			});
			void save('a');
			void save({ rows: [1] });
			serverComponent({
				input: z.object({ id: z.string() }),
				refresh: { middleware: [requireUser], check: ({ input }) => assertOwner(input.id) },
				render: () => null,
			});
			serverComponent({
				input: z.object({ id: z.string() }),
				// @ts-expect-error A check refuses by throwing, so it cannot answer with a boolean.
				refresh: { middleware: [requireUser], check: ({ input, locals }) => input.id === locals.user },
				render: () => null,
			});
		};
		expect(declareTypes).toBeTypeOf('function');
	});
});
