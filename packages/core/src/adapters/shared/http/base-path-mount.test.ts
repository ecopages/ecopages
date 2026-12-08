import { describe, expect, it } from 'vitest';
import { createMountResponse, resolveMount, sitePathnameOf } from './base-path-mount.ts';

describe('resolveMount', () => {
	it('keeps every pathname as the Site Path with no Base Path', () => {
		expect(resolveMount(new URL('http://h/a/b?x=1'), '')).toEqual({ kind: 'site', pathname: '/a/b' });
	});

	it.each([
		['/sub/', '/'],
		['/sub/about', '/about'],
		['/sub/a%2Fb', '/a%2Fb'],
		['/sub/sub/x', '/sub/x'],
	])('strips the prefix from %s', (pathname, sitePathname) => {
		expect(resolveMount(new URL(`http://h${pathname}`), '/sub')).toEqual({ kind: 'site', pathname: sitePathname });
	});

	it('redirects the bare prefix to its trailing slash and keeps the query', () => {
		expect(resolveMount(new URL('http://h/sub?x=1&y=2'), '/sub')).toEqual({
			kind: 'redirect',
			location: '/sub/?x=1&y=2',
		});
		expect(resolveMount(new URL('http://h/a/b'), '/a/b')).toEqual({ kind: 'redirect', location: '/a/b/' });
	});

	it.each(['/', '/about', '/subway', '/Sub/', '/sub%2F'])('puts %s outside the prefix', (pathname) => {
		expect(resolveMount(new URL(`http://h${pathname}`), '/sub')).toEqual({ kind: 'outside' });
	});
});

describe('createMountResponse', () => {
	it('answers a redirect with 308', () => {
		const response = createMountResponse({ kind: 'redirect', location: '/sub/?x=1' });
		expect(response.status).toBe(308);
		expect(response.headers.get('Location')).toBe('/sub/?x=1');
	});

	it('answers a path outside with a plain 404', async () => {
		const response = createMountResponse({ kind: 'outside' });
		expect(response.status).toBe(404);
		expect(await response.text()).toBe('Not Found');
	});
});

describe('sitePathnameOf', () => {
	it('returns the Site Path inside the prefix and undefined outside it', () => {
		expect(sitePathnameOf(new URL('http://h/sub/assets/app.css'), '/sub')).toBe('/assets/app.css');
		expect(sitePathnameOf(new URL('http://h/sub'), '/sub')).toBeUndefined();
		expect(sitePathnameOf(new URL('http://h/assets/app.css'), '/sub')).toBeUndefined();
	});
});
