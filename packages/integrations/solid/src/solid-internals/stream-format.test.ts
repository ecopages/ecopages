import { describe, expect, it } from 'vitest';
import { closeDocument, readDroppedFragment, readFragments, withoutDocumentTail } from './stream-format.ts';

const marks = { start: '<!--start-->', end: '<!--end-->' };
const mark = (html: string) => `${marks.start}${html}${marks.end}`;
const script = (code: string) => `<script nonce="n">${code}</script>`;
const stylesheet = '<link rel="stylesheet" href="/a.css" media="(width > 600px)">';

describe('readFragments', () => {
	it('gives each fragment a frame whose html holds no template of Solid', () => {
		const text = `${script('r=1')}<template id="eco-1-0">${mark('<p>one</p>')}</template>${script('$df("eco-1-0")')}${stylesheet}<template id="eco-1-1" e>${mark('<p>two</p>')}</template>`;

		expect(readFragments(text, marks)).toEqual([
			{ before: script('r=1'), html: '', after: '' },
			{
				before: '<template id="eco-1-0">',
				html: '<p>one</p>',
				after: `</template>${script('$df("eco-1-0")')}${stylesheet}`,
			},
			{ before: '<template id="eco-1-1" e>', html: '<p>two</p>', after: '</template>' },
		]);
	});

	it('gives text without a fragment one frame', () => {
		expect(readFragments(script('r=1'), marks)).toEqual([{ before: script('r=1'), html: '', after: '' }]);
		expect(readFragments('', marks)).toEqual([]);
	});

	it('takes the marks off content inside other content', () => {
		const text = `<template id="a">${mark(`<b>${mark('x')}</b>${mark(mark(''))}`)}</template><template id="b">${mark('')}</template>`;

		expect(readFragments(text, marks).map(({ html }) => html)).toEqual(['<b>x</b>', '']);
	});

	it.each([
		['content outside a template', `<div hidden id="a">${mark('one')}</div>`],
		['content without an end', `<template id="a">${marks.start}one</template>`],
		['more in the template than the content', `<template id="a">${mark('one')}<p>two</p></template>`],
	])('fails for %s', (_name, text) => {
		expect(() => readFragments(text, marks)).toThrow(/Solid \d+\.\d+\.\d+ streamed late content/);
	});
});

it('keeps the script of a dropped fragment, which later ones need', () => {
	const [frame] = readFragments(`<template id="a">${mark('one')}</template>${script('function $df(){}')}`, marks);

	expect(readDroppedFragment(frame!)).toBe(script('function $df(){}'));
});

it('ends the shell of a document and takes the end off the last text', () => {
	expect(closeDocument('<html><head></head><body><p>a</p>')).toBe('<html><head></head><body><p>a</p></body></html>');
	expect(closeDocument('<html><body></body>')).toBe('<html><body></body></html>');
	expect(withoutDocumentTail('<script></script></body></html>')).toBe('<script></script>');
});
