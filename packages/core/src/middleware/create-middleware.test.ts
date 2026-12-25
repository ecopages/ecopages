import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { runMiddlewareChain } from '../adapters/shared/http/run-middleware-chain.ts';
import { HttpError } from '../errors/http-error.ts';
import type { GuardResult } from '../types/middleware-types.ts';
import {
	composeMiddleware,
	createGuard,
	createMiddleware,
	flattenMiddleware,
	isGuardStage,
} from './create-middleware.ts';

type TestContext = { readonly locals: Record<string, unknown>; readonly request: Request };

function context(): TestContext {
	return { locals: {}, request: new Request('http://localhost/') };
}

async function run(entries: Parameters<typeof flattenMiddleware>[0], ctx: TestContext) {
	return runMiddlewareChain(flattenMiddleware<TestContext>(entries), ctx, async () => new Response('done'));
}

describe('createMiddleware and composeMiddleware', () => {
	it('merges what each stage passes to next into locals, in order', async () => {
		const first = createMiddleware((_ctx, next) => next({ a: 1 }));
		const second = composeMiddleware(first, (ctx, next) => next({ b: ctx.locals.a + 1 }));
		const ctx = context();

		const response = await run([second], ctx);

		expect(await response.text()).toBe('done');
		expect(ctx.locals).toEqual({ a: 1, b: 2 });
	});

	it('lets a later stage override an earlier key', async () => {
		const theme = createMiddleware((_ctx, next) => next({ theme: 'dark' }));
		const retheme = createMiddleware((_ctx, next) => next({ theme: 'blue' }));
		const ctx = context();

		await run([theme, retheme], ctx);

		expect(ctx.locals).toEqual({ theme: 'blue' });
	});

	it('stops the request when a stage returns a Response, so later stages and the terminal do not run', async () => {
		const seen: string[] = [];
		const gate = createMiddleware(() => new Response('closed', { status: 503 }));
		const after = createMiddleware((_ctx, next) => {
			seen.push('after');
			return next();
		});

		const response = await run([gate, after], context());

		expect(response.status).toBe(503);
		expect(seen).toEqual([]);
	});

	it('rejects a stage reached twice, naming both positions', () => {
		const requireSession = createMiddleware((_ctx, next) => next({ session: 'u1' }));
		const adminOnly = composeMiddleware(requireSession, (ctx, next) =>
			next({ role: `admin-${ctx.locals.session}` }),
		);

		expect(() => flattenMiddleware([requireSession, adminOnly], 'route GET /me')).toThrow(
			/route GET \/me runs the same middleware stage twice, at positions 0 and 1/,
		);
	});

	it('rejects a copy of a middleware, which carries the brand but no stages', () => {
		const requireSession = createMiddleware((_ctx, next) => next({ session: 'u1' }));

		expect(() => flattenMiddleware([{ ...requireSession }])).toThrow(/did not make/);
	});

	it('rejects a duplicate inside a composition', () => {
		const requireSession = createMiddleware((_ctx, next) => next({ session: 'u1' }));

		expect(() => composeMiddleware(requireSession, requireSession)).toThrow(
			/composition runs the same middleware stage twice/,
		);
	});

	it('answers with a response that replaces the one next resolved with', async () => {
		const replace = createMiddleware(async (_ctx, next) => {
			await next();
			return new Response('replacement');
		});

		expect(await (await run([replace], context())).text()).toBe('replacement');
	});

	it('rejects a second call to next from one stage', async () => {
		const twice = createMiddleware(async (_ctx, next) => {
			await next();
			return next();
		});

		await expect(run([twice], context())).rejects.toThrow(/more than once/);
	});

	it('still lets a stage edit the response after next', async () => {
		const stamp = createMiddleware(async (_ctx, next) => {
			const response = await next();
			response.headers.set('x-handled', '1');
			return response;
		});

		const response = await run([stamp], context());

		expect(response.headers.get('x-handled')).toBe('1');
	});

	it('runs a plain function in the list as one stage that provides nothing', async () => {
		const plain = (_ctx: unknown, next: () => Promise<Response>) => next();
		const ctx = context();

		const response = await run([plain, createMiddleware((_c, next) => next({ k: 1 }))], ctx);

		expect(await response.text()).toBe('done');
		expect(ctx.locals).toEqual({ k: 1 });
	});

	it('flattens an undefined list to no stages', () => {
		expect(flattenMiddleware(undefined)).toEqual([]);
	});
});

describe('createGuard', () => {
	const requireRole = (role: string) =>
		createGuard((ctx, next) => {
			const user = { role: ctx.request.headers.get('x-role') };
			if (!user.role) throw HttpError.Unauthorized();
			if (user.role !== role) return new Response(null, { status: 403 });
			return next({ user });
		});
	const as = (role?: string): TestContext => ({
		locals: {},
		request: new Request('http://localhost/', { headers: role ? { 'x-role': role } : {} }),
	});

	it('lets a request through with typed locals, or refuses it', async () => {
		const listed = composeMiddleware(requireRole('editor'), (ctx, next) => {
			const role: string | null = ctx.locals.user.role;
			return next({ role });
		});
		const allowed = as('editor');
		expect((await run([listed], allowed)).status).toBe(200);
		expect(allowed.locals.role).toBe('editor');
		expect((await run([listed], as('viewer'))).status).toBe(403);
		await expect(run([listed], as())).rejects.toMatchObject({ status: 401 });
	});

	it('runs nothing behind a guard that calls next before it refuses', async () => {
		const seen: string[] = [];
		const hasty = createGuard(async (_ctx, next) => {
			next({ user: 'nobody' });
			await new Promise((resolve) => setTimeout(resolve, 1));
			return new Response(null, { status: 403 });
		});
		const after = createMiddleware((_ctx, next) => {
			seen.push('after');
			return next();
		});
		const ctx = context();
		expect((await run([hasty, after], ctx)).status).toBe(403);
		expect(seen).toEqual([]);
		expect(ctx.locals).toEqual({});
	});

	it('refuses the request of a guard that returns nothing', async () => {
		// @ts-expect-error It calls next and does not return it.
		const forgetful = createGuard((_ctx, next) => {
			next();
		});
		// @ts-expect-error The same in an async guard.
		const forgetfulLater = createGuard(async (_ctx, next) => {
			next();
		});
		await expect(run([forgetful], context())).rejects.toThrow(/A guard returned nothing/);
		await expect(run([forgetfulLater], context())).rejects.toThrow(/A guard returned nothing/);
	});

	it('refuses the request of a guard that forgot to await what it provides', async () => {
		const readUser = async (): Promise<{ name: string } | undefined> => undefined;
		const hasty = createGuard((_ctx, next) => {
			const user = readUser();
			if (!user) throw HttpError.Unauthorized();
			return next({ user });
		});
		await expect(run([hasty], context())).rejects.toThrow(/provided "user" as a promise/);
	});

	it('refuses the request of a guard that forgot to await all of its locals', async () => {
		const requireUser = async (request: Request): Promise<{ user: string }> => {
			throw HttpError.Unauthorized(request.url);
		};
		const hasty = createGuard((ctx, next) => {
			// @ts-expect-error A promise is no locals.
			return next(requireUser(ctx.request));
		});
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		onTestFinished(() => void process.off('unhandledRejection', unhandled));
		await expect(run([hasty], context())).rejects.toThrow(/called next\(\) with a promise/);
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(unhandled).not.toHaveBeenCalled();
	});

	it('refuses a result of next that another request, another guard or its constructor made', async () => {
		const seen: unknown[] = [];
		const after = createMiddleware((ctx, next) => {
			seen.push({ ...ctx.locals });
			return next();
		});
		let kept: GuardResult | undefined;
		const keeping = createGuard((ctx, next) => (kept ??= next({ who: ctx.request.headers.get('x-role') })));
		expect((await run([keeping, after], as('first'))).status).toBe(200);
		const second = as('second');
		await expect(run([keeping, after], second)).rejects.toThrow(/next\(\) of another call/);
		expect(second.locals).toEqual({});

		const borrowing = createGuard(() => kept!);
		await expect(run([borrowing, after], as('third'))).rejects.toThrow(/next\(\) of another call/);
		const building = createGuard((_ctx, next) => {
			const { constructor } = next() as unknown as { constructor: new (locals: object) => GuardResult };
			return new constructor({ who: 'anyone' });
		});
		await expect(run([building, after], as('fourth'))).rejects.toThrow(/next\(\) of another call/);
		expect(seen).toEqual([{ who: 'first' }]);
	});

	it.each<[string, unknown, RegExp]>([
		['true', true, /a value that decides nothing/],
		['false', false, /a value that decides nothing/],
		['null', null, /a value that decides nothing/],
		['an object', {}, /a value that decides nothing/],
		['an error it should throw', HttpError.Unauthorized(), /returned HttpError instead of throwing it/],
	])('refuses the request of a guard that returns %s', async (_name, value, message) => {
		const guard = createGuard(() => value as Response);
		await expect(run([guard], context())).rejects.toThrow(message);
	});

	it('is refused where it is defined without a function', () => {
		expect(() => createGuard(undefined as never)).toThrow(/needs the function that decides/);
		expect(() => createGuard([requireRole('editor')], undefined as never)).toThrow(/needs the function/);
	});

	it('runs the guards it builds on first, with their locals typed', async () => {
		const seen: string[] = [];
		const requireOwn = createGuard([requireRole('editor')], async ({ locals }, next) => {
			const role: string | null = locals.user.role;
			seen.push(`own ${role}`);
			return next({ own: true });
		});
		const listed = composeMiddleware(requireOwn, (ctx, next) => {
			const both: [string | null, boolean] = [ctx.locals.user.role, ctx.locals.own];
			// @ts-expect-error No guard provided it.
			void ctx.locals.other;
			return next({ both });
		});
		const allowed = as('editor');
		expect((await run([listed], allowed)).status).toBe(200);
		expect(allowed.locals.both).toEqual(['editor', true]);
		expect((await run([listed], as('viewer'))).status).toBe(403);
		expect(seen).toEqual(['own editor']);
	});

	it('says so when a list names a guard that another entry builds on', () => {
		const editor = requireRole('editor');
		const own = createGuard([editor], (_ctx, next) => next());
		expect(() => flattenMiddleware([editor, own])).toThrow(/runs the same middleware stage twice/);
	});

	it('is known as a guard, also in a composition, and other middleware is not', () => {
		const holdsGuard = (entry: Parameters<typeof flattenMiddleware>[0]) =>
			flattenMiddleware(entry).some(isGuardStage);
		const session = createMiddleware((_ctx, next) => next({ session: null }));
		const guard = requireRole('editor');
		expect(holdsGuard([guard])).toBe(true);
		expect(holdsGuard([composeMiddleware(session, composeMiddleware(guard))])).toBe(true);
		expect(holdsGuard([session, (_ctx: never, _next: never) => new Response()])).toBe(false);
	});
});
