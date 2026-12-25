import { afterEach, describe, expect, it } from 'vitest';
import { ECO_HMR_HREF_ATTRIBUTE, ECO_HMR_INLINE_ATTRIBUTE } from '../../client/navigation-attributes.ts';
import { prepareNavigationHead, recordServerHead } from './navigation-head.ts';

const FIRST = '/packages/core/src/router/client/navigation-head.fixture.css';
const SECOND = '/packages/core/src/router/client/navigation-head-order.fixture.css';

function parseDocument(head: string): Document {
	return new DOMParser().parseFromString(
		`<!DOCTYPE html><html><head>${head}</head><body></body></html>`,
		'text/html',
	);
}

function insertRuntimeStyle(): HTMLStyleElement {
	const style = document.createElement('style');
	style.setAttribute('data-emotion', 'css');
	style.textContent = '.css-runtime { color: red; }';
	document.head.append(style);
	return style;
}

function stylesheetPaths(): string[] {
	return [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(
		(link) => new URL(link.href).pathname,
	);
}

afterEach(() => {
	document.head.replaceChildren();
});

describe('a head update after the server head was recorded', () => {
	it('removes only elements the server rendered, so an element the page inserted at runtime stays', async () => {
		document.head.innerHTML = `<title>First</title><link rel="stylesheet" href="${FIRST}">`;
		recordServerHead();
		const runtimeStyle = insertRuntimeStyle();

		const update = await prepareNavigationHead(parseDocument('<title>Second</title>'));
		update.commit();

		expect(stylesheetPaths()).toEqual([]);
		expect(runtimeStyle.isConnected).toBe(true);
		expect(document.title).toBe('Second');
	});

	it('takes each committed head as the server head the next update diffs against', async () => {
		const first = await prepareNavigationHead(parseDocument(`<link rel="stylesheet" href="${SECOND}">`));
		first.commit();
		const runtimeStyle = insertRuntimeStyle();

		const second = await prepareNavigationHead(parseDocument('<title>Third</title>'));
		second.commit();

		expect(stylesheetPaths()).toEqual([]);
		expect(runtimeStyle.isConnected).toBe(true);
	});
});

describe('an inline stylesheet an edit replaced by a link', () => {
	const inline = (text: string) => `<style ${ECO_HMR_HREF_ATTRIBUTE}="${FIRST}">${text}</style>`;

	/** The page of `inline('.a {}')` after an edit, as the HMR client leaves it; `waiting` keeps the `<style>` too. */
	async function editInlineStylesheet(waiting: boolean): Promise<void> {
		const page = await prepareNavigationHead(parseDocument(inline('.a {}')));
		page.commit();
		recordServerHead();
		const style = document.head.querySelector('style')!;
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.setAttribute(ECO_HMR_HREF_ATTRIBUTE, FIRST);
		link.setAttribute(ECO_HMR_INLINE_ATTRIBUTE, '');
		link.href = `${FIRST}?t=1`;
		style.after(link);
		if (!waiting) style.remove();
	}

	it.each([
		['once the link has loaded', false],
		['while the link still loads', true],
	])('leaves the page it does not belong to, and comes back as the new style, %s', async (_when, waiting) => {
		await editInlineStylesheet(waiting);

		const away = await prepareNavigationHead(parseDocument('<title>Away</title>'));
		away.commit();
		expect(document.head.querySelectorAll('style, link')).toHaveLength(0);

		const back = await prepareNavigationHead(parseDocument(inline('.a { color: red }')));
		back.commit();
		expect([...document.head.querySelectorAll('style, link')].map((element) => element.outerHTML)).toEqual([
			inline('.a { color: red }'),
		]);
	});

	it.each([[false], [true]])(
		'gives its place to the style of a page that has it too, waiting: %s',
		async (waiting) => {
			await editInlineStylesheet(waiting);
			const last = document.createElement('style');
			last.textContent = '.last {}';
			document.head.append(last);

			const next = await prepareNavigationHead(parseDocument(inline('.a { color: red }')));
			next.commit();

			expect([...document.head.querySelectorAll('style, link')].map((element) => element.textContent)).toEqual([
				'.a { color: red }',
				'.last {}',
			]);
		},
	);
});
