import { HttpError } from '@ecopages/core/errors';
import { afterEach, expect, it, vi } from 'vitest';
import { serverFunctionReference } from './browser.ts';

vi.mock('../../hydration/browser/foreign-boundary.ts', () => ({ foreignBoundaryReference: () => () => null }));
vi.mock('../../hydration/browser/page-runtime-api.ts', () => ({ getPageState: () => undefined }));

afterEach(() => vi.unstubAllGlobals());

const answer = (body: string, type: string, init: { redirected?: boolean; url?: string } = {}) => {
	const response = new Response(body, { headers: { 'Content-Type': type } });
	Object.defineProperties(response, {
		redirected: { value: init.redirected ?? false },
		url: { value: init.url ?? 'http://app.test/_eco/server/x' },
	});
	vi.stubGlobal('location', { origin: 'http://app.test' });
	vi.stubGlobal('fetch', async () => response);
	return serverFunctionReference('x', 'save')();
};

it('returns the value of an answer', async () => {
	expect(await answer('{"value":{"saved":true}}', 'application/json')).toEqual({ saved: true });
});

it('names the page a call was redirected to, without its query', async () => {
	const redirected = { redirected: true, url: 'http://app.test/sign-in?token=SECRET' };
	await expect(answer('<html>', 'text/html', redirected)).rejects.toMatchObject({
		name: 'ServerFunctionError',
		status: 200,
		message: 'save: The call was redirected to /sign-in',
	});
});

it('fails with the status, message and details of the HttpError a handler threw', async () => {
	vi.stubGlobal('fetch', async () => HttpError.Conflict('Taken', { suggestion: 'ada-2' }).toResponse());
	await expect(serverFunctionReference('x', 'save')()).rejects.toMatchObject({
		name: 'ServerFunctionError',
		status: 409,
		message: 'save: Taken',
		details: { suggestion: 'ada-2' },
	});
});

it('says that an answer is not one of a server function', async () => {
	await expect(answer('<html>', 'text/html')).rejects.toMatchObject({
		name: 'ServerFunctionError',
		message: 'save: The answer is text/html, not the answer of a server function',
	});
});

it.each([
	[{ discount: Number.NaN }, 'NaN as input.discount'],
	[{ rows: [undefined] }, 'undefined in an array as input.rows.0'],
	[{ tags: new Set(['a']) }, 'a Set as input.tags'],
])('refuses input that JSON would change, before any request: %o', async (input, found) => {
	const request = vi.fn();
	vi.stubGlobal('fetch', request);

	await expect(serverFunctionReference('x', 'save')(input)).rejects.toThrow(`save: the call got ${found}`);
	expect(request).not.toHaveBeenCalled();
});

it.each([undefined, null, 'a', { note: undefined, list: [1, null] }])('sends input JSON keeps: %o', async (input) => {
	const request = vi.fn(async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }));
	vi.stubGlobal('fetch', request);

	await serverFunctionReference('x', 'save')(input);

	expect(request).toHaveBeenCalledOnce();
});
