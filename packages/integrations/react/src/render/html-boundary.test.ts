import { describe, expect, it } from 'vitest';
import { hasSingleRootElement, rendersBodyElement } from './html-boundary.ts';

describe('hasSingleRootElement', () => {
	it('returns true for a single normal root element', () => {
		expect(hasSingleRootElement('<div><span>Hello</span></div>')).toBe(true);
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

describe('rendersBodyElement', () => {
	it.each([
		['alone', '<body class="site"><p>Hi</p></body>'],
		[
			'after hoisted tags',
			'<link rel="preload" href="/a"/><script async="" src="/s"></script><title>T</title><body></body>',
		],
	])('finds a root <body> %s', (_name, html) => {
		expect(rendersBodyElement(html)).toBe(true);
	});

	it.each([
		['no <body>', '<main>Hi</main>'],
		['<body> in the text of a script', '<script>const html = "<body>";</script><main></main>'],
		['<body> in raw markup inside an element', '<div><template><body></body></template></div>'],
	])('finds none with %s', (_name, html) => {
		expect(rendersBodyElement(html)).toBe(false);
	});
});
