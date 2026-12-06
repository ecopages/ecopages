import { afterEach, describe, expect, it } from 'vitest';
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
