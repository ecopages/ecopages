import { describe, expect, it } from 'vitest';
import { closeDocument, readDroppedFragment, readFragments, withoutDocumentTail } from './stream-format.ts';

const RENDER = 'eco-1-';
const script = (code: string) => `<script nonce="n">${code}</script>`;

describe('readFragments', () => {
	it('gives each fragment a frame whose html holds no template of Solid', () => {
		const text = `${script('_$HY.r["eco-1-0"]=1')}<template id="eco-1-0"><p>one</p></template>${script('$df("eco-1-0")')}<template id="eco-1-1" e><p>two</p></template>`;

		expect(readFragments(text, RENDER)).toEqual([
			{ before: script('_$HY.r["eco-1-0"]=1'), html: '', after: '' },
			{ before: '<template id="eco-1-0">', html: '<p>one</p>', after: `</template>${script('$df("eco-1-0")')}` },
			{ before: '<template id="eco-1-1" e>', html: '<p>two</p>', after: '</template>' },
		]);
	});

	it('keeps templates in the content, such as the place of a nested <Loading>', () => {
		const html =
			'<template id="pl-eco-1-01"></template><i>Loading</i><!--pl-eco-1-01--><template><b>own</b></template>';

		const [frame] = readFragments(
			`<template id="eco-1-0">${html}</template>${script('for(i=0;i<1;i++)$df()')}`,
			RENDER,
		);

		expect(frame!.html).toBe(html);
	});

	it('leaves alone text that shows a fragment of another render', () => {
		const html = '<template id="eco-2-0">other</template>';

		expect(readFragments(`<template id="eco-1-0">${html}</template>`, RENDER)).toHaveLength(1);
	});

	it('accepts the stylesheets of a fragment', () => {
		const text = `<style data-asset="a">p>a{color:red}</style><template id="eco-1-0">x</template><link rel="stylesheet" href="/a.css" data-dfc="eco-1-0">`;

		expect(readFragments(text, RENDER).map(({ html }) => html)).toEqual(['', 'x']);
	});

	it.each([
		['a stylesheet with ">" in an attribute', '<link rel="stylesheet" href="/a.css" media="(width > 600px)">'],
		['a script of 16 MB', script('x'.repeat(16 * 1024 * 1024))],
	])('accepts %s', (_name, surroundings) => {
		const [lead, frame] = readFragments(
			`${surroundings}<template id="eco-1-0">x</template>${surroundings}`,
			RENDER,
		);

		expect(lead!.before === surroundings).toBe(true);
		expect(frame!.after === `</template>${surroundings}`).toBe(true);
	});

	it.each([
		['shows a fragment of the same render', '<template id="eco-1-9"><b>x</b></template><p>tail</p>'],
		[
			'shows one after a template and a script',
			'<template>a</template><script>1</script><template id="eco-1-9">x</template>',
		],
		['holds an end tag in a comment', '<!-- </template> --><p>tail</p>'],
		['holds an end tag in an attribute', '<p title="</template>">tail</p>'],
		['holds an end tag in a script', '<script>const end = "</template>";</script><p>tail</p>'],
	])('keeps content whole that %s', (_name, html) => {
		const text = `<template id="eco-1-0">${html}</template>${script('$df()')}<template id="eco-1-1">next</template>`;

		expect(readFragments(text, RENDER).map((frame) => frame.html)).toEqual([html, 'next']);
	});

	it.each([
		['content outside a fragment', '<div hidden id="eco-1-0">one</div>'],
		['a fragment without an end', '<template id="eco-1-0"><p>one</p>'],
		['content behind a fragment', '<template id="eco-1-0">one</template><p>two</p>'],
		['a script without an end', '<template id="eco-1-0">one</template><script>$df('],
	])('fails for %s', (_name, text) => {
		expect(() => readFragments(text, RENDER)).toThrow(/Solid \d+\.\d+\.\d+ streamed late content/);
	});
});

it('keeps the script of a dropped fragment, which later ones need', () => {
	const [frame] = readFragments(`<template id="eco-1-0">one</template>${script('function $df(){}')}`, RENDER);

	expect(readDroppedFragment(frame!)).toBe(script('function $df(){}'));
});

it('ends the shell of a document and takes the end off the last text', () => {
	expect(closeDocument('<html><head></head><body><p>a</p>')).toBe('<html><head></head><body><p>a</p></body></html>');
	expect(closeDocument('<html><body></body>')).toBe('<html><body></body></html>');
	expect(withoutDocumentTail('<script></script></body></html>')).toBe('<script></script>');
});
