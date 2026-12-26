import { describe, expect, it } from 'vitest';
import {
	assertDistinctIntegrationRoutes,
	assertIntegrationRoutePath,
	findAppRoutesOnIntegrationRoutes,
} from './integration-routes.ts';

describe('assertIntegrationRoutePath', () => {
	it.each(['', '_actions/:id', undefined])('refuses the path %j and names the Integration', (path) => {
		expect(() => assertIntegrationRoutePath('orders', { method: 'POST', path: path as string })).toThrow(
			/Invalid route path for POST in the "orders" Integration/,
		);
	});

	it('takes a path that starts with a slash', () => {
		expect(() => assertIntegrationRoutePath('orders', { method: 'POST', path: '/_actions/:id' })).not.toThrow();
	});
});

describe('assertDistinctIntegrationRoutes', () => {
	it('refuses one method and pattern in two Integrations and names both', () => {
		expect(() =>
			assertDistinctIntegrationRoutes([
				{ method: 'POST', path: '/_actions/:id', integration: 'orders' },
				{ method: 'POST', path: '/_actions/[name]', integration: 'forms' },
			]),
		).toThrow(
			'The "orders" Integration route POST /_actions/:id and the "forms" Integration route POST /_actions/[name] answer the same requests.',
		);
	});

	it('takes another method or another pattern', () => {
		expect(() =>
			assertDistinctIntegrationRoutes([
				{ method: 'POST', path: '/_actions/:id', integration: 'orders' },
				{ method: 'GET', path: '/_actions/:id', integration: 'forms' },
				{ method: 'POST', path: '/_actions/*', integration: 'forms' },
			]),
		).not.toThrow();
	});
});

describe('findAppRoutesOnIntegrationRoutes', () => {
	const route = { method: 'POST' as const, path: '/_actions/:id', integration: 'orders' };

	it('warns for an app route with the method and pattern of an Integration', () => {
		expect(findAppRoutesOnIntegrationRoutes([{ method: 'POST', path: '/_actions/[name]' }, route])).toEqual([
			'The app route POST /_actions/[name] and the "orders" Integration route POST /_actions/:id answer the same requests. The app route answers them; the Integration\'s never runs.',
		]);
	});

	it('warns for a literal app route on an address a param of an Integration route takes', () => {
		expect(findAppRoutesOnIntegrationRoutes([{ method: 'POST', path: '/_actions/save' }, route])).toEqual([
			'The app route POST /_actions/save takes an address of the "orders" Integration route POST /_actions/:id. The app route answers it; the Integration\'s never does.',
		]);
	});

	it('is quiet for a literal app route under a catch-all of an Integration', () => {
		const assets = { method: 'GET' as const, path: '/_assets/*', integration: 'orders' };
		expect(findAppRoutesOnIntegrationRoutes([{ method: 'GET', path: '/_assets/logo' }, assets])).toEqual([]);
	});

	it('is quiet for another method or pattern', () => {
		const appRoutes = [
			{ method: 'GET' as const, path: '/_actions/:id' },
			{ method: 'POST' as const, path: '/_actions/*' },
		];
		expect(findAppRoutesOnIntegrationRoutes([...appRoutes, route])).toEqual([]);
	});
});
