import { describe, expect, it, vi } from 'vitest';
import {
	type EcoFragmentClick,
	isFragmentPopState,
	isHtmlPageResponse,
	isSamePageHref,
} from './link-navigation-policy.ts';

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

describe('isFragmentPopState', () => {
	const page = 'http://localhost:3000/docs/page';
	const section = `${page}#section`;

	it.each([
		['a fragment added', section, page, true],
		['a fragment removed', page, section, true],
		['another fragment', `${page}#other`, section, true],
		['an empty fragment', `${page}#`, page, true],
		['the same URL with a fragment', section, section, false],
		['the same URL without a fragment', page, page, false],
		['another query', `${page}?tab=2#section`, page, false],
		['another page', 'http://localhost:3000/docs/other#section', page, false],
	])('answers for %s without a click', (_name, href, shownHref, expected) => {
		expect(isFragmentPopState(href, shownHref, null, 0)).toBe(expected);
	});

	const click = (options: { href?: string; cancelled?: boolean } = {}): EcoFragmentClick => {
		const event = new Event('click', { cancelable: true }) as MouseEvent;
		if (options.cancelled) event.preventDefault();
		return { href: options.href ?? section, event, timestamp: 100 };
	};

	it.each([
		['the same fragment again', section, click(), 110, true],
		['a fragment after a script changed the URL', `${page}?error=x`, click(), 110, true],
		['a click that a script cancelled', section, click({ cancelled: true }), 110, false],
		['a click on another fragment', section, click({ href: `${page}#other` }), 110, false],
		['a click of long ago', section, click(), 1101, false],
	])('answers for %s', (_name, shownHref, fragmentClick, now, expected) => {
		expect(isFragmentPopState(section, shownHref, fragmentClick, now)).toBe(expected);
	});
});
