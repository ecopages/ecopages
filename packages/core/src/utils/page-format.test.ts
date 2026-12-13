import { describe, expect, test } from 'vitest';
import { collapseRequestPathname, routePagePath, toPagePath } from './page-format.ts';

describe('toPagePath', () => {
	test.each([
		['/docs/intro', '/docs/intro/'],
		['/docs/intro/', '/docs/intro/'],
		['/docs/intro//', '/docs/intro/'],
		['/', '/'],
		['/docs/intro?tab=1#usage', '/docs/intro/?tab=1#usage'],
		['/docs/intro/#usage', '/docs/intro/#usage'],
		['/?q=1', '/?q=1'],
		['/404/', '/404'],
		['/500?x=1', '/500?x=1'],
		['/docs/404', '/docs/404/'],
	])('spells %s as %s', (path, expected) => {
		expect(toPagePath(path)).toBe(expected);
	});

	test.each(['docs/intro', '//cdn.example.com/x', ''])('refuses %j, which is no site-root path', (path) => {
		expect(() => toPagePath(path)).toThrow(TypeError);
	});
});

describe('collapseRequestPathname', () => {
	test.each([
		['/docs/intro', '/docs/intro'],
		['//docs/intro', '/docs/intro'],
		['/docs//intro/', '/docs/intro/'],
		['//', '/'],
	])('collapses %s to %s', (pathname, expected) => {
		expect(collapseRequestPathname(pathname)).toBe(expected);
	});
});

describe('routePagePath', () => {
	test.each([
		['/docs/intro', '/docs/intro/'],
		['//docs/intro', '/docs/intro/'],
		['/docs//intro/', '/docs/intro/'],
		['//', '/'],
	])('spells the request path %s of a Page as %s', (pathname, expected) => {
		expect(routePagePath(pathname, false)).toBe(expected);
	});

	test('leaves a route that claims a file extension unspelled', () => {
		expect(routePagePath('/feeds/main.xml', true)).toBeUndefined();
	});
});
