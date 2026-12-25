import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appLogger } from '../global/app-logger.ts';
import { createTriggerRoot, placeLazyTriggers, TRIGGER_ROOT_TAG, wrapMarkup } from './lazy-trigger-root.ts';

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
		[
			'the element after those that show nothing',
			'<link rel="x"/><meta/><style>a > b {} <i></style><script>"<b>"</script><template><u></u></template><p></p>',
			'<link rel="x"/><meta/><style>a > b {} <i></style><script>"<b>"</script><template><u></u></template><p data-eco-trigger="t"></p>',
		],
		[
			'an element that names the attribute in another',
			'<p title="put data-eco-trigger= here"></p>',
			'<p data-eco-trigger="t" title="put data-eco-trigger= here"></p>',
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

	it.each([
		['after', `${wrap('t', '<b></b>one')}two`, '<b data-eco-trigger="t"></b>one<!-- -->two'],
		['before', `one${wrap('t', 'two<b></b>')}`, 'one<!-- -->two<b data-eco-trigger="t"></b>'],
		[
			'between two of them',
			`${wrap('t', '<b></b>one')}${wrap('t', 'two<b></b>')}`,
			'<b data-eco-trigger="t"></b>one<!-- -->two<b data-eco-trigger="t"></b>',
		],
		['around one that rendered nothing', `one${wrap('t', '')}two`, 'one<!-- -->two'],
	])('keeps the text %s a Component apart, which React finds as a node of its own', (_, content, expected) => {
		expect(placeLazyTriggers(`<p>${content}</p>`)).toBe(`<p>${expected}</p>`);
	});

	it.each([
		['an attribute', (tags: string) => `<p title="${tags}">x</p>`],
		['a comment', (tags: string) => `<!--${tags}--><p></p>`],
		['a script', (tags: string) => `<p></p><script>const tags = '${tags}'</script>`],
	])('leaves %s that names an element like the wrapper as it is', (_, write) => {
		const html = write('<eco-trigger-root data-eco-trigger="x"></eco-trigger-root>');

		expect(TRIGGER_ROOT_TAG).toMatch(/^eco-trigger-root-[\da-f-]{36}$/);
		expect(placeLazyTriggers(html)).toBe(html);
		expect(placeLazyTriggers(wrap('t', html))).toBe(html.replace('<p', '<p data-eco-trigger="t"'));
	});

	it('warns once for each file that renders only text, and keeps the text', () => {
		const text = wrap('t', 'plain', 'src/[id].tsx');

		expect(placeLazyTriggers(`${text}<p></p>${text}`)).toBe('plain<p></p>plain');
		expect(appLogger.warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/src\/\[id\]\.tsx .*only text/));
	});

	it.each(['<!--$?--><template id="B:0"></template><i>wait</i>', '<template data-jsx-async="1"></template>'])(
		'fails for content that is still to come, naming the file: %s',
		(late) => {
			expect(() => placeLazyTriggers(`${wrap('t', late, 'src/[id].tsx')}<p></p>`)).toThrow(
				/src\/\[id\]\.tsx .*waits for content/,
			);
		},
	);
});
