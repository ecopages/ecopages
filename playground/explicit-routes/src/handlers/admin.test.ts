import { afterEach, expect, test, vi } from 'vitest';
import { assertAdmin } from './admin';

afterEach(() => {
	vi.unstubAllEnvs();
});

const withHeader = (authorization?: string) =>
	new Request('https://playground.test/api/v1/admin/posts', { headers: authorization ? { authorization } : {} });

const unauthorized = expect.objectContaining({ status: 401 });

test('without ADMIN_TOKEN nobody is an admin', () => {
	vi.stubEnv('ADMIN_TOKEN', '');

	for (const authorization of [undefined, 'Bearer ', 'Bearer undefined']) {
		expect(() => assertAdmin(withHeader(authorization))).toThrow(unauthorized);
	}
});

test('only the right token is an admin', () => {
	vi.stubEnv('ADMIN_TOKEN', 'right-token');

	for (const authorization of [undefined, 'Bearer wrong-token', 'Bearer right-tokeN', 'right-token']) {
		expect(() => assertAdmin(withHeader(authorization))).toThrow(unauthorized);
	}
	expect(() => assertAdmin(withHeader('Bearer right-token'))).not.toThrow();
});
