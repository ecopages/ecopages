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

it('says that an answer is not one of a server function', async () => {
	await expect(answer('<html>', 'text/html')).rejects.toMatchObject({
		name: 'ServerFunctionError',
		message: 'save: The answer is text/html, not the answer of a server function',
	});
});
