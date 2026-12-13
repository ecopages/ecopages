import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	BASE_PATH_ENV,
	BASE_URL_ENV,
	getBasePath,
	getBaseUrl,
	isWithinBasePath,
	joinBasePath,
	normalizeBasePath,
	toAbsoluteUrl,
	withBasePath,
} from './base-path.ts';

afterEach(() => {
	vi.unstubAllEnvs();
});

describe('normalizeBasePath', () => {
	it.each([
		['', ''],
		['/', ''],
		['  /  ', ''],
		['sub', '/sub'],
		['/sub', '/sub'],
		['/sub/', '/sub'],
		['a/b.c/d_e~f-g', '/a/b.c/d_e~f-g'],
	])('normalizes %j to %j', (input, expected) => {
		expect(normalizeBasePath(input)).toBe(expected);
	});

	it.each([
		['/a//b', ''],
		['/a/./b', '.'],
		['/a/../b', '..'],
		['/a b', 'a b'],
		['/a%20b', 'a%20b'],
		['/a?x', 'a?x'],
		['/a#x', 'a#x'],
		['/a\\b', 'a\\b'],
		['//', ''],
	])('rejects %j and names segment %j', (input, segment) => {
		expect(() => normalizeBasePath(input)).toThrow(`segment ${JSON.stringify(segment)}`);
	});
});

describe('normalizeBasePath and the dev server endpoints', () => {
	it.each(['/assets', '/assets/docs', 'assets', '/_hmr'])(
		'rejects %j, which starts in a root dev endpoint folder',
		(input) => {
			expect(() => normalizeBasePath(input)).toThrow(
				/cannot start with "\/(?:assets|_hmr)", where the dev server answers/u,
			);
		},
	);

	it.each(['/docs/assets', '/my-assets', '/hmr'])('accepts %j, whose first segment is free', (input) => {
		expect(normalizeBasePath(input)).toBe(input);
	});
});

describe('joinBasePath', () => {
	it('prefixes the root, a path, and keeps query and hash', () => {
		expect(joinBasePath('/sub', '/')).toBe('/sub/');
		expect(joinBasePath('/sub', '/a?b#c')).toBe('/sub/a?b#c');
	});

	it('returns the path unchanged with no base path', () => {
		expect(joinBasePath('', '/a?b')).toBe('/a?b');
	});

	it('prefixes twice when called twice', () => {
		expect(joinBasePath('/sub', joinBasePath('/sub', '/a'))).toBe('/sub/sub/a');
	});

	it.each(['a', '', '//cdn.example/a', 'https://example.com/a'])('throws a TypeError for %j', (path) => {
		expect(() => joinBasePath('/sub', path)).toThrow(TypeError);
	});
});

describe('the process base path', () => {
	it('has no basePath before an app config is finalized, while links keep their path', () => {
		vi.stubEnv(BASE_PATH_ENV, undefined);
		expect(() => getBasePath()).toThrow('getBasePath() was called before createApp() finalized the app config.');
		expect(withBasePath('/a')).toBe('/a');
		expect(isWithinBasePath('/anything')).toBe(true);
	});

	it('reads the basePath config finalization set, the origin root as an empty string', () => {
		vi.stubEnv(BASE_PATH_ENV, '/sub');
		expect(getBasePath()).toBe('/sub');
		vi.stubEnv(BASE_PATH_ENV, '');
		expect(getBasePath()).toBe('');
	});

	it('prefixes paths and absolute URLs', () => {
		vi.stubEnv(BASE_PATH_ENV, '/sub');
		expect(withBasePath('/docs/intro')).toBe('/sub/docs/intro');
		expect(toAbsoluteUrl('/docs/intro', 'https://example.test/')).toBe('https://example.test/sub/docs/intro');
		expect(toAbsoluteUrl('/', 'https://example.test')).toBe('https://example.test/sub/');
	});

	it('builds absolute URLs on the process baseUrl when no origin is given', () => {
		vi.stubEnv(BASE_PATH_ENV, '/sub');
		vi.stubEnv(BASE_URL_ENV, 'https://app.example/');
		expect(getBaseUrl()).toBe('https://app.example/');
		expect(toAbsoluteUrl('/docs/intro')).toBe('https://app.example/sub/docs/intro');
		expect(toAbsoluteUrl('/docs/intro', 'https://other.example')).toBe('https://other.example/sub/docs/intro');
	});

	it('has no baseUrl before an app config is finalized', () => {
		vi.stubEnv(BASE_URL_ENV, undefined);
		expect(() => getBaseUrl()).toThrow('getBaseUrl() was called before createApp() finalized the app config.');
		expect(() => toAbsoluteUrl('/a')).toThrow('before createApp()');
		expect(toAbsoluteUrl('/a', 'https://example.test')).toBe('https://example.test/a');
	});

	it('matches whole segments only', () => {
		vi.stubEnv(BASE_PATH_ENV, '/sub');
		expect(isWithinBasePath('/sub')).toBe(true);
		expect(isWithinBasePath('/sub/')).toBe(true);
		expect(isWithinBasePath('/sub/a')).toBe(true);
		expect(isWithinBasePath('/subway')).toBe(false);
		expect(isWithinBasePath('/Sub/a')).toBe(false);
		expect(isWithinBasePath('/')).toBe(false);
	});
});
