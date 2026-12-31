import { describe, expect, it } from 'vitest';
import { hasSingleRootElement, rendersDocumentElement } from './html-boundary.ts';

describe('hasSingleRootElement', () => {
	it('returns true for a single normal root element', () => {
		expect(hasSingleRootElement('<div><span>Hello</span></div>')).toBe(true);
	});

	it.each([
		['a script', '<div><script>const s = "</div>"</script><span>x</span></div>'],
		['a JSON-LD script', '<div><script type="application/ld+json">{"html":"</div>"}</script></div>'],
		['a style', '<div><style>.a::after{content:"</div>"}</style>x</div>'],
		['a comment', '<div><!-- </div> --><span>x</span></div>'],
		['a root that is itself a script', '<script>const s = "</script-like>"</script>'],
	])('returns true for a single root that holds tag-like text in %s', (_name, html) => {
		expect(hasSingleRootElement(html)).toBe(true);
	});

	it.each([
		['a comment with an opening tag', '<div><!-- <div> --></div>'],
		['a script with an opening tag', '<div><script>"<div>"</script></div>'],
		['a quote in an unquoted attribute value', '<div data-x=5"><p data-y=it\'s data-z=a="b>a</p></div>'],
	])('returns true for a root that holds %s', (_name, html) => {
		expect(hasSingleRootElement(html)).toBe(true);
	});

	it.each([
		['a second root after a script that holds a closing tag', '<div><script>"</div>"</script></div><p></p>'],
		['text before the element', 'text<div></div>'],
		['a comment before the element', '<!-- a --><div></div>'],
		['a comment that never ends', '<div><!-- </div>'],
		['a script that never ends', '<div><script></div>'],
	])('returns false for %s', (_name, html) => {
		expect(hasSingleRootElement(html)).toBe(false);
	});

	it('returns false for sibling root elements', () => {
		expect(hasSingleRootElement('<span>One</span><span>Two</span>')).toBe(false);
	});

	it('returns true for a single self-closing root', () => {
		expect(hasSingleRootElement('<custom-element />')).toBe(true);
	});

	it('returns true for a single void root tag', () => {
		expect(hasSingleRootElement('<img src="/a.png">')).toBe(true);
	});

	it('returns false for non-element output', () => {
		expect(hasSingleRootElement('plain text')).toBe(false);
	});

	it('returns true when only trailing whitespace follows root', () => {
		expect(hasSingleRootElement('<section>Body</section>   \n')).toBe(true);
	});

	it('returns false when another element follows closing root', () => {
		expect(hasSingleRootElement('<section>Body</section><footer>x</footer>')).toBe(false);
	});
});

describe('rendersDocumentElement', () => {
	it.each([
		['<body> alone', '<body class="site"><p>Hi</p></body>'],
		[
			'<body> after hoisted tags',
			'<link rel="preload" href="/a"/><script async="" src="/s"></script><title>T</title><body></body>',
		],
		['<body> after <head>', '<head><meta name="a" content="b"/></head><body></body>'],
		['<html> around <body>', '<html lang="en"><head></head><body></body></html>'],
		['<html> without <body>', '<html><head></head><main></main></html>'],
		['<body> in another element', '<div class="root"><body></body></div>'],
		['<body> after an attribute that holds ">"', '<div title="a > b" data-x=\'"\'><body></body></div>'],
		['<body> after a closed <template>', '<template><p></p></template><body></body>'],
	])('finds %s', (_name, html) => {
		expect(rendersDocumentElement(html)).toBe(true);
	});

	it.each([
		['neither tag', '<main>Hi</main>'],
		['a tag whose name only starts alike', '<body-text>Hi</body-text><html-view></html-view>'],
		['escaped text', '<pre><code>&lt;html&gt;&lt;body&gt;</code></pre>'],
		['an attribute', '<div title="<body>" data-code=\'<html>\'>Hi</div>'],
		['a script', '<script>const html = "<body>";</script><main></main>'],
		['a style', '<style>p::after { content: "<body>" }</style>'],
		['a textarea', '<textarea><html><body></body></html></textarea>'],
		['a noscript', '<noscript><body></body></noscript>'],
		['a comment', '<!-- <body> --><p></p>'],
		['a <template>, nested ones included', '<template><template></template><body></body></template><p></p>'],
		['a tag that never ends', '<div title="<body>'],
	])('finds none in %s', (_name, html) => {
		expect(rendersDocumentElement(html)).toBe(false);
	});

	it.each([
		['few enough that an exponential scan ends', 28],
		['many enough that a quadratic scan is slow', 50_000],
	])('reads the hoisted scripts of a Page once: %s', (_name, count) => {
		const html = `${'<script async="" src="/s.js"></script>'.repeat(count)}<main data-code="<body>"></main>`;

		expect(rendersDocumentElement(html)).toBe(false);
	});
});
