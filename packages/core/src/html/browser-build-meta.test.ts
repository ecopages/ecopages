import { describe, expect, it } from 'vitest';
import { stampBrowserBuildMeta } from './browser-build-meta.ts';

const META = '<meta name="eco-browser-build" content="build">';
const stamp = (html: string) => stampBrowserBuildMeta(html, 'build');

describe('stampBrowserBuildMeta', () => {
	it.each([
		['a head', '<!DOCTYPE html><html lang="en"><head>', '<title>x</title></head><body></body></html>'],
		['a head with attributes, in capitals', '<HTML>\n<HEAD data-a="<head>">', '<title>x</title></HEAD></HTML>'],
		['a comment that names a head', '<!-- <head> --><html><!-- a > b --><head>', '</head></html>'],
		['no head tag', '<!DOCTYPE html>\n<html>', '\n<title>x</title><body></body></html>'],
		['no html tag', '<!DOCTYPE html>', '<title>x</title><p>text</p>'],
		['a header and no head', '<html>', '<header>x</header></html>'],
		['markup only', '', '<main>x</main>'],
		['text only', '', 'x <head></head>'],
		['a comment that never ends', '<html>', '<!-- <head></head>'],
		['nothing', '', ''],
	])('writes the identity where the head of a document with %s starts', (_name, before, after) => {
		expect(stamp(`${before}${after}`)).toBe(`${before}${META}${after}`);
	});

	it('comes before a copy in the markup, since the first one counts', () => {
		const html = stamp('<html><head><meta name="eco-browser-build" content="stale"></head></html>');
		expect(html.indexOf('content="build"')).toBeLessThan(html.indexOf('content="stale"'));
	});

	it('escapes the identity', () => {
		expect(stampBrowserBuildMeta('<head></head>', 'a"b')).toContain('content="a&quot;b"');
	});
});
