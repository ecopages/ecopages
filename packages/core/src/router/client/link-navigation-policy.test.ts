import { describe, expect, it, vi } from 'vitest';
import { isFragmentNavigation, isHtmlPageResponse, isSamePageHref } from './link-navigation-policy.ts';

describe('isHtmlPageResponse', () => {
	it.each([
		{ contentType: 'text/html; charset=utf-8', expected: true },
		{ contentType: 'text/html', expected: true },
		{ contentType: 'Text/HTML', expected: true },
		{ contentType: 'application/xhtml+xml', expected: true },
		{ contentType: 'text/plain', expected: false },
		{ contentType: 'text/markdown', expected: false },
		{ contentType: 'application/json', expected: false },
		{ contentType: null, expected: false },
	])('answers $expected for $contentType', ({ contentType, expected }) => {
		const headers = contentType === null ? undefined : { 'Content-Type': contentType };
		expect(isHtmlPageResponse(new Response(null, { headers }))).toBe(expected);
	});
});

describe('isSamePageHref', () => {
	const current = 'http://localhost:3000/docs/page?tab=a';

	it.each([
		{ href: '/docs/page?tab=a', expected: true },
		{ href: '/docs/page?tab=a#section', expected: true },
		{ href: 'page?tab=a', expected: true },
		{ href: '/docs/page/?tab=a', expected: true },
		{ href: '/docs/?tab=a', expected: false },
		{ href: '/docs/page?tab=b', expected: false },
		{ href: '/docs/other?tab=a', expected: false },
		{ href: 'http://example.com/docs/page?tab=a', expected: false },
		{ href: '', expected: false },
	])('answers $expected for $href', ({ href, expected }) => {
		expect(isSamePageHref(href, current)).toBe(expected);
	});

	it('takes the directory spelling of the current Page for the same Page', () => {
		expect(isSamePageHref('/docs/page', 'http://localhost:3000/docs/page/')).toBe(true);
	});

	it('compares paths on a server whose DOM defines a window without a location', () => {
		vi.stubGlobal('window', {});

		expect(isSamePageHref('/docs/page#section', '/docs/page')).toBe(true);
	});
});

describe('isFragmentNavigation', () => {
	const page = 'http://localhost:3000/docs/page';

	it.each([
		['a fragment added', `${page}#section`, page, true],
		['a fragment removed', page, `${page}#section`, true],
		['the same fragment again', `${page}#section`, `${page}#section`, true],
		['an empty fragment', `${page}#`, page, true],
		['the same URL without a fragment', page, page, false],
		['another query', `${page}?tab=2#section`, page, false],
		['another page', 'http://localhost:3000/docs/other#section', page, false],
	])('answers for %s', (_name, href, previousHref, expected) => {
		expect(isFragmentNavigation(href, previousHref)).toBe(expected);
	});
});
