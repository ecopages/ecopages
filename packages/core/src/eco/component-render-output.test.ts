import { describe, expect, test } from 'vitest';
import { addTriggerAttribute, isThenable } from './component-render-output.ts';

const TRIGGER_ID = 'eco-trigger-abc123';

describe('addTriggerAttribute', () => {
	describe('basic element injection', () => {
		test('injects into a plain div', () => {
			const result = addTriggerAttribute('<div>content</div>', TRIGGER_ID);
			expect(result).toBe(`<div data-eco-trigger="${TRIGGER_ID}">content</div>`);
		});

		test('injects into a custom element', () => {
			const result = addTriggerAttribute('<my-counter value="0"></my-counter>', TRIGGER_ID);
			expect(result).toBe(`<my-counter data-eco-trigger="${TRIGGER_ID}" value="0"></my-counter>`);
		});

		test('injects into an element that already has attributes', () => {
			const result = addTriggerAttribute('<div class="foo" id="bar">content</div>', TRIGGER_ID);
			expect(result).toBe(`<div data-eco-trigger="${TRIGGER_ID}" class="foo" id="bar">content</div>`);
		});

		test('injects into a self-closing void element', () => {
			const result = addTriggerAttribute('<img src="x.png" alt="" />', TRIGGER_ID);
			expect(result).toBe(`<img data-eco-trigger="${TRIGGER_ID}" src="x.png" alt="" />`);
		});

		test('injects into an element with no attributes and immediate close', () => {
			const result = addTriggerAttribute('<section></section>', TRIGGER_ID);
			expect(result).toBe(`<section data-eco-trigger="${TRIGGER_ID}"></section>`);
		});
	});

	describe('leading non-element nodes are skipped', () => {
		test('skips leading whitespace and injects into the first element', () => {
			const result = addTriggerAttribute('   \n  <div>content</div>', TRIGGER_ID);
			expect(result).toBe(`   \n  <div data-eco-trigger="${TRIGGER_ID}">content</div>`);
		});

		test('skips a leading HTML comment', () => {
			const result = addTriggerAttribute('<!-- wrapper --><div>content</div>', TRIGGER_ID);
			expect(result).toBe(`<!-- wrapper --><div data-eco-trigger="${TRIGGER_ID}">content</div>`);
		});

		test('skips a Lit SSR part comment and injects into the host element', () => {
			const result = addTriggerAttribute(
				'<!--lit-part SJL2YkzXbQY=--><div class="discovery-counter-host">x</div>',
				TRIGGER_ID,
			);
			expect(result).toBe(
				`<!--lit-part SJL2YkzXbQY=--><div data-eco-trigger="${TRIGGER_ID}" class="discovery-counter-host">x</div>`,
			);
		});

		test('does not inject a second trigger when the host already has one', () => {
			const html = `<div data-eco-trigger="${TRIGGER_ID}" class="host">x</div>`;
			expect(addTriggerAttribute(html, 'eco-trigger-other')).toBe(html);
		});

		test('skips multiple leading HTML comments', () => {
			const result = addTriggerAttribute('<!-- a --><!-- b --><span>text</span>', TRIGGER_ID);
			expect(result).toBe(`<!-- a --><!-- b --><span data-eco-trigger="${TRIGGER_ID}">text</span>`);
		});

		test.each([
			['<style>a > b {}</style>', '<p></p>'],
			['<script>"<i>"</script>', '<p></p>'],
			['<link rel="x"><meta name="y">', '<p></p>'],
			['<template><i></i></template>', '<p></p>'],
			['<x-host style="display:contents">', '<p></p></x-host>'],
		])('skips %s, which never becomes visible', (hidden, rest) => {
			expect(addTriggerAttribute(`${hidden}${rest}`, TRIGGER_ID)).toBe(
				`${hidden}${rest.replace('<p', `<p data-eco-trigger="${TRIGGER_ID}"`)}`,
			);
		});

		test('leaves markup whose first content is still to come', () => {
			const html = '<template id="pl-1"></template><p>wait</p>';
			expect(addTriggerAttribute(html, TRIGGER_ID)).toBe(html);
		});

		test('skips a leading doctype declaration', () => {
			const result = addTriggerAttribute('<!DOCTYPE html><html lang="en"></html>', TRIGGER_ID);
			expect(result).toBe(`<!DOCTYPE html><html data-eco-trigger="${TRIGGER_ID}" lang="en"></html>`);
		});

		test('skips a leading XML processing instruction', () => {
			const result = addTriggerAttribute('<?xml version="1.0"?><root/>', TRIGGER_ID);
			expect(result).toBe(`<?xml version="1.0"?><root data-eco-trigger="${TRIGGER_ID}"/>`);
		});

		test('skips comment then whitespace then element', () => {
			const result = addTriggerAttribute('<!-- note -->\n<article>body</article>', TRIGGER_ID);
			expect(result).toBe(`<!-- note -->\n<article data-eco-trigger="${TRIGGER_ID}">body</article>`);
		});
	});

	describe('only the first element is modified', () => {
		test('does not inject into sibling elements', () => {
			const result = addTriggerAttribute('<div>first</div><div>second</div>', TRIGGER_ID);
			expect(result).toBe(`<div data-eco-trigger="${TRIGGER_ID}">first</div><div>second</div>`);
		});
	});

	describe('fallback when no element is found', () => {
		test('preserves JSX template metadata while injecting into the first string', () => {
			const strings = ['<theme-toggle class=', '></theme-toggle>'];
			Object.defineProperty(strings, 'raw', {
				value: ['<theme-toggle class=', '></theme-toggle>'],
			});

			const template = {
				_$rType$: 1,
				rootLocalName: 'theme-toggle',
				strings,
				values: ['radiant-switch'],
			};

			const result = addTriggerAttribute(template, TRIGGER_ID) as unknown as {
				_$rType$: number;
				rootLocalName: string;
				strings: string[];
				values: unknown[];
			};

			expect(result._$rType$).toBe(1);
			expect(result.rootLocalName).toBe('theme-toggle');
			expect(result.values).toEqual(['radiant-switch']);
			expect(result.strings).toEqual([
				`<theme-toggle data-eco-trigger="${TRIGGER_ID}" class=`,
				'></theme-toggle>',
			]);
			expect(Object.getOwnPropertyDescriptor(result.strings, 'raw')?.value).toEqual([
				`<theme-toggle data-eco-trigger="${TRIGGER_ID}" class=`,
				'></theme-toggle>',
			]);
		});

		test('injects into parts-based JSX templates that end at the tag name', () => {
			const strings = ['<theme-toggle', '></theme-toggle>'];
			Object.defineProperty(strings, 'raw', {
				value: ['<theme-toggle', '></theme-toggle>'],
			});

			const template = {
				_$rType$: 1,
				rootLocalName: 'theme-toggle',
				parts: [{ kind: 'attr', name: 'class', type: 'attribute' }],
				strings,
				values: ['radiant-switch'],
			};

			const result = addTriggerAttribute(template, TRIGGER_ID) as unknown as {
				_$rType$: number;
				rootLocalName: string;
				parts: unknown[];
				strings: string[];
				values: unknown[];
			};

			expect(result._$rType$).toBe(1);
			expect(result.rootLocalName).toBe('theme-toggle');
			expect(result.parts).toEqual([{ kind: 'attr', name: 'class', type: 'attribute' }]);
			expect(result.values).toEqual(['radiant-switch']);
			expect(result.strings).toEqual([`<theme-toggle data-eco-trigger="${TRIGGER_ID}"`, '></theme-toggle>']);
			expect(Object.getOwnPropertyDescriptor(result.strings, 'raw')?.value).toEqual([
				`<theme-toggle data-eco-trigger="${TRIGGER_ID}"`,
				'></theme-toggle>',
			]);
		});

		test('adds the trigger to the props a custom element root is server-rendered from', () => {
			const props = { class: 'radiant-switch', children: 'x' };
			const template = {
				_$rType$: 1,
				rootLocalName: 'theme-toggle',
				parts: [{ kind: 'attr', name: 'class', type: 'attribute' }],
				ssrIntrinsicProps: props,
				strings: ['<theme-toggle', '></theme-toggle>'],
				values: ['radiant-switch'],
			};

			const result = addTriggerAttribute(template, TRIGGER_ID) as unknown as {
				ssrIntrinsicProps: Record<string, unknown>;
			};

			expect(result.ssrIntrinsicProps).toEqual({ ...props, 'data-eco-trigger': TRIGGER_ID });
			expect(props).not.toHaveProperty('data-eco-trigger');
		});

		test('keeps a trigger the custom element root props already carry', () => {
			const template = {
				rootLocalName: 'theme-toggle',
				ssrIntrinsicProps: { 'data-eco-trigger': 'eco-trigger-other' },
				strings: ['<theme-toggle data-eco-trigger=', '></theme-toggle>'],
				values: ['eco-trigger-other'],
			};

			const result = addTriggerAttribute(template, TRIGGER_ID) as unknown as {
				ssrIntrinsicProps: Record<string, unknown>;
			};

			expect(result.ssrIntrinsicProps).toEqual({ 'data-eco-trigger': 'eco-trigger-other' });
		});

		test.each([undefined, null])('adds the trigger when the custom element root props carry %s for it', (empty) => {
			const template = {
				rootLocalName: 'theme-toggle',
				ssrIntrinsicProps: { class: 'radiant-switch', 'data-eco-trigger': empty },
				strings: ['<theme-toggle', '></theme-toggle>'],
				values: ['radiant-switch'],
			};

			const result = addTriggerAttribute(template, TRIGGER_ID) as unknown as {
				ssrIntrinsicProps: Record<string, unknown>;
			};

			expect(result.ssrIntrinsicProps).toEqual({ class: 'radiant-switch', 'data-eco-trigger': TRIGGER_ID });
		});

		test('preserves SSR markup node output while injecting into outerHTML', () => {
			const markupNode = {
				nodeType: 1,
				get outerHTML() {
					return '<theme-toggle class="radiant-switch"></theme-toggle>';
				},
			};

			const result = addTriggerAttribute(markupNode, TRIGGER_ID) as typeof markupNode;

			expect(result.nodeType).toBe(1);
			expect(result.outerHTML).toBe(
				`<theme-toggle data-eco-trigger="${TRIGGER_ID}" class="radiant-switch"></theme-toggle>`,
			);
		});

		test('returns the original string unchanged when there is no opening tag', () => {
			const input = 'just some text';
			expect(addTriggerAttribute(input, TRIGGER_ID)).toBe(input);
		});

		test('returns the original string unchanged when input is empty', () => {
			expect(addTriggerAttribute('', TRIGGER_ID)).toBe('');
		});
	});

	describe('fragments', () => {
		const template = (...strings: string[]) => ({ strings, values: [] as unknown[] });

		test('stamps only the first element of a fragment and keeps its siblings', () => {
			const fragment = [template('<button>Go</button>'), template('<p>note</p>')];

			const result = addTriggerAttribute(fragment, TRIGGER_ID) as unknown as Array<{ strings: string[] }>;

			expect(Array.isArray(result)).toBe(true);
			expect(result.map((item) => item.strings.join(''))).toEqual([
				`<button data-eco-trigger="${TRIGGER_ID}">Go</button>`,
				'<p>note</p>',
			]);
		});

		test('stamps the first element past leading text, nulls and nested fragments', () => {
			const fragment = ['text ', null, false, [template('<em>a</em>'), template('<em>b</em>')]];

			const result = addTriggerAttribute(fragment, TRIGGER_ID) as unknown as [
				string,
				null,
				false,
				Array<{ strings: string[] }>,
			];

			expect(result[0]).toBe('text ');
			expect(result[3].map((item) => item.strings.join(''))).toEqual([
				`<em data-eco-trigger="${TRIGGER_ID}">a</em>`,
				'<em>b</em>',
			]);
		});

		test('never stringifies a fragment', () => {
			const result = addTriggerAttribute([template('<i>a</i>'), template('<i>b</i>')], TRIGGER_ID);

			expect(typeof result).not.toBe('string');
		});
	});

	test.each([42, null, { type: 'section' }])(
		'leaves %s, which holds no markup core can read, as it is',
		(content) => {
			expect(addTriggerAttribute(content, TRIGGER_ID)).toBe(content);
		},
	);
});

describe('isThenable', () => {
	test('returns true for a native Promise', () => {
		expect(isThenable(Promise.resolve())).toBe(true);
	});

	test('returns true for a plain object with a then function', () => {
		expect(isThenable({ then: () => {} })).toBe(true);
	});

	test('returns false for a plain string', () => {
		expect(isThenable('hello')).toBe(false);
	});

	test('returns false for a number', () => {
		expect(isThenable(42)).toBe(false);
	});

	test('returns false for null', () => {
		expect(isThenable(null)).toBe(false);
	});

	test('returns false for an object without then', () => {
		expect(isThenable({ value: 1 })).toBe(false);
	});

	test('returns false when then is not a function', () => {
		expect(isThenable({ then: 'not-a-function' })).toBe(false);
	});
});
