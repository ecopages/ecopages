import { createElement, Fragment, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LazyTrigger } from './lazy-trigger-browser.ts';

let root: Root;

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	document.body.innerHTML = `<script type="ecopages/global-injector-map">{"listed":{},"inner":{}}</script><div id="root"></div>`;
	root = createRoot(document.getElementById('root')!);
});

afterEach(() => {
	root.unmount();
	document.body.innerHTML = '';
});

const show = (content: ReactNode, triggerId = 'listed') =>
	flushSync(() => root.render(createElement(LazyTrigger, { triggerId }, content)));

const holders = () =>
	[...document.querySelectorAll('[data-eco-trigger]')].map(
		(element) => `${element.id}:${element.getAttribute('data-eco-trigger')}`,
	);

const p = (id: string, props: Record<string, unknown> = {}) => createElement('p', { key: id, id, ...props });

describe('the lazy trigger of output only the browser renders', () => {
	it('goes on the first element, also one a component renders, and adds no element', () => {
		const Card = () => createElement(Fragment, null, p('first'), p('second'));
		show(createElement(Card));
		expect(holders()).toEqual(['first:listed']);
		expect(document.getElementById('root')!.childElementCount).toBe(2);
		expect(console.warn).not.toHaveBeenCalled();
	});

	it('passes elements that are never shown, and goes into one without a box', () => {
		show([
			createElement('style', { key: 'style' }),
			createElement('div', { key: 'host', style: { display: 'contents' } }, p('inside')),
		]);
		expect(holders()).toEqual(['inside:listed']);
	});

	it('follows the content when React puts another element first', () => {
		show([p('old')]);
		show([createElement('section', { key: 'new', id: 'new' }), p('old')]);
		expect(holders()).toEqual(['new:listed']);
		show([createElement('section', { key: 'other', id: 'other' })]);
		expect(holders()).toEqual(['other:listed']);
	});

	it('moves to the next element when the one that held it is gone, and no element is new', () => {
		show([p('a'), p('b')]);
		show([p('b')]);
		expect(holders()).toEqual(['b:listed']);
		show([createElement('section', { key: 'new', id: 'new' }), p('b')]);
		expect(holders()).toEqual(['new:listed']);
	});

	it('leaves the trigger of an inner Component where it is', () => {
		show(createElement(LazyTrigger, { triggerId: 'inner' }, p('shared')));
		expect(holders()).toEqual(['shared:inner']);
	});

	it('warns once when the Page lists no scripts for the trigger', () => {
		show(p('one'), 'unknown');
		show([p('one'), p('two')], 'unknown');
		expect(console.warn).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('this Page lists none for it'),
			document.getElementById('one'),
		);
	});
});
