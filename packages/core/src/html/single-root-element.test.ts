import { describe, expect, it } from 'vitest';
import { hasSingleRootElement } from './single-root-element.ts';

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

	it.each(['<ul><li>a<li>b</ul>', '<div><p>a<p>b</div>', '<table><tr><td>a</table>'])(
		'takes a root whose children leave out end tags: %s',
		(html) => {
			expect(hasSingleRootElement(html)).toBe(true);
		},
	);

	it.each(['<p>a<p>b', '<div><div></div>', '<div></div><br>'])('does not take %s as one root element', (html) => {
		expect(hasSingleRootElement(html)).toBe(false);
	});

	it('reads an unquoted value that ends in a slash as a value, not as a self-closing tag', () => {
		expect(hasSingleRootElement('<a href=/docs/>x</a>')).toBe(true);
	});

	it.each(['__kitajs_foreign_subtree__root__1__', '__ecopages-jsx_foreign_subtree__eco-page-1_n_2__3__'])(
		'counts a Foreign Subtree token as an element: %s',
		(html) => {
			expect(hasSingleRootElement(html)).toBe(true);
		},
	);

	it.each([
		'__react_foreign_subtree__root__1____react_foreign_subtree__root__2__',
		'__react_foreign_subtree__root__1__<p>x</p>',
	])('counts each Foreign Subtree token on its own: %s', (html) => {
		expect(hasSingleRootElement(html)).toBe(false);
	});
});
