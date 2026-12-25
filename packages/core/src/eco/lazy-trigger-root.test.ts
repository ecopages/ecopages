import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appLogger } from '../global/app-logger.ts';
import { createTriggerRoot, placeLazyTriggers, wrapMarkup } from './lazy-trigger-root.ts';

const wrap = (id: string, content: string, file = `src/${id}.tsx`) => wrapMarkup(content, createTriggerRoot(id, file));

describe('placeLazyTriggers', () => {
	beforeEach(() => {
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
	});

	it.each([
		['an element', '<p class="a">x</p>', '<p data-eco-trigger="t" class="a">x</p>'],
		['a void element', '<br/>', '<br data-eco-trigger="t"/>'],
		[
			'the first element of a fragment',
			'text<!--c--><b>1</b><i>2</i>',
			'text<!--c--><b data-eco-trigger="t">1</b><i>2</i>',
		],
		['an element behind a comment with a tag', '<!-- <a> --><b></b>', '<!-- <a> --><b data-eco-trigger="t"></b>'],
		[
			'the element inside one that has no box',
			'<eco-island style="display:contents" title="a>b"><p>x</p></eco-island>',
			'<eco-island style="display:contents" title="a>b"><p data-eco-trigger="t">x</p></eco-island>',
		],
		['nothing', '', ''],
		['a comment alone', '<!--empty-->', '<!--empty-->'],
	])('handles %s', (_, content, expected) => {
		expect(placeLazyTriggers(`<main>${wrap('t', content)}</main>`)).toBe(`<main>${expected}</main>`);
	});

	it('returns markup without a lazy trigger as it is', () => {
		const html = '<main>1 < 2 <p data-eco-trigger="t">x</p></main>';

		expect(placeLazyTriggers(html)).toBe(html);
	});

	it('gives each use of one Component its trigger, and one inside another both', () => {
		const inner = wrap('in', '<i></i>');

		expect(placeLazyTriggers(`${inner}${wrap('out', `<div>${inner}</div>`)}`)).toBe(
			'<i data-eco-trigger="in"></i><div data-eco-trigger="out"><i data-eco-trigger="in"></i></div>',
		);
		expect(appLogger.warn).not.toHaveBeenCalled();
	});

	it('keeps the inner trigger on a shared root, and names the Component whose scripts never load', () => {
		const html = placeLazyTriggers(wrap('out', wrap('in', '<i></i>'), 'src/a & b.tsx'));

		expect(html).toBe('<i data-eco-trigger="in"></i>');
		expect(appLogger.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('src/a & b.tsx'));
	});

	it('looks past an inner Component that rendered nothing', () => {
		expect(placeLazyTriggers(wrap('out', `${wrap('in', '')}<p></p>`))).toBe('<p data-eco-trigger="out"></p>');
	});

	it('keeps two texts apart that React would find as two nodes', () => {
		expect(placeLazyTriggers(`<p>${wrap('t', '<b></b>one')}two</p>`)).toBe(
			'<p><b data-eco-trigger="t"></b>one<!-- -->two</p>',
		);
	});

	it.each([
		['only text', 'plain', 'it renders only text'],
		['content that is still to come', '<!--$?--><template id="B:0"></template><i>wait</i>', 'waits for content'],
	])('fails for %s, naming the file', (_, content, reason) => {
		expect(() => placeLazyTriggers(`${wrap('t', content, 'src/[id].tsx')}<p></p>`)).toThrow(
			new RegExp(`src/\\[id\\]\\.tsx .*${reason}`),
		);
	});
});
