import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	formatPagePath,
	formatRequestPagePath,
	getPageFormat,
	PAGE_FORMAT_ENV,
	resolvePageFormat,
	toPagePath,
} from './page-format.ts';

describe('formatPagePath', () => {
	test.each([
		['/docs/intro', '/docs/intro/', '/docs/intro'],
		['/docs/intro/', '/docs/intro/', '/docs/intro'],
		['/docs/intro//', '/docs/intro/', '/docs/intro'],
		['/', '/', '/'],
		['/docs/intro?tab=1#usage', '/docs/intro/?tab=1#usage', '/docs/intro?tab=1#usage'],
		['/docs/intro/#usage', '/docs/intro/#usage', '/docs/intro#usage'],
		['/?q=1', '/?q=1', '/?q=1'],
		['/404/', '/404', '/404'],
		['/500?x=1', '/500?x=1', '/500?x=1'],
		['/docs/404', '/docs/404/', '/docs/404'],
	])('spells %s as %s under directory and %s under file', (path, directory, file) => {
		expect(formatPagePath('directory', path)).toBe(directory);
		expect(formatPagePath('file', path)).toBe(file);
	});

	test.each(['docs/intro', '//cdn.example.com/x', ''])('refuses %j, which is no site-root path', (path) => {
		expect(() => formatPagePath('directory', path)).toThrow(TypeError);
	});
});

describe('formatRequestPagePath', () => {
	test.each([
		['/docs/intro', '/docs/intro/', '/docs/intro'],
		['//docs/intro', '/docs/intro/', '/docs/intro'],
		['/docs//intro/', '/docs/intro/', '/docs/intro'],
		['//', '/', '/'],
	])('spells the request path %s as %s under directory and %s under file', (pathname, directory, file) => {
		expect(formatRequestPagePath('directory', pathname)).toBe(directory);
		expect(formatRequestPagePath('file', pathname)).toBe(file);
	});
});

describe('resolvePageFormat', () => {
	test('defaults to directory and refuses any other value', () => {
		expect(resolvePageFormat(undefined)).toBe('directory');
		expect(resolvePageFormat('file')).toBe('file');
		expect(() => resolvePageFormat('flat')).toThrow(`build.pageFormat must be 'directory' or 'file', got "flat".`);
	});
});

describe('toPagePath', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	test("follows the process's page format, directory when none was set", () => {
		vi.stubEnv(PAGE_FORMAT_ENV, undefined);
		expect([getPageFormat(), toPagePath('/about')]).toEqual(['directory', '/about/']);

		vi.stubEnv(PAGE_FORMAT_ENV, 'file');
		expect([getPageFormat(), toPagePath('/about/')]).toEqual(['file', '/about']);
	});
});
