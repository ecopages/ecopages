import RefreshRuntime from 'react-refresh/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHmrHandlers } from '../../../../../core/src/hmr/client/hmr-handler-registry.ts';
import { acceptModule } from './refresh-runtime.ts';

/** A module URL the browser can import, holding `source`; the fragment keeps each URL apart. */
function moduleUrl(source: string, version: number): string {
	return `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}#v${version}`;
}

const FIXTURE_STYLESHEET = '/packages/core/src/router/client/navigation-head.fixture.css';

/** Answers the fetch of the page's server render with a document whose head is `head`. */
function serveHead(head: string) {
	return vi.spyOn(window, 'fetch').mockImplementation(
		async () =>
			new Response(`<!DOCTYPE html><html><head>${head}</head><body></body></html>`, {
				headers: { 'content-type': 'text/html' },
			}),
	);
}

beforeEach(() => {
	serveHead('');
});

afterEach(() => {
	document.head.replaceChildren();
	vi.restoreAllMocks();
});

describe('acceptModule', () => {
	it('refreshes a module whose running and new versions export only components', async () => {
		const performReactRefresh = vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		const running = moduleUrl('export function Clicker() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export function Clicker() { return 1; }', 2))).resolves.toBe(true);
		expect(performReactRefresh).toHaveBeenCalledOnce();
	});

	it('declines a module that also exports something other than a component', async () => {
		const performReactRefresh = vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		const running = moduleUrl("export const LABEL = 'Presses'; export function Labeled() { return null; }", 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(
			handler!(moduleUrl("export const LABEL = 'Pushes'; export function Labeled() { return null; }", 2)),
		).resolves.toBe(false);
		expect(performReactRefresh).not.toHaveBeenCalled();
	});

	it('declines a module that stops exporting only components', async () => {
		const running = moduleUrl('export function Card() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export const useCard = () => null;', 2))).resolves.toBe(false);
	});

	it('brings the head in line with the server render of the page once it refreshes', async () => {
		vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		const fetchPage = serveHead(`<link rel="stylesheet" href="${FIXTURE_STYLESHEET}">`);
		const running = moduleUrl('export function Panel() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export function Panel() { return 1; }', 2))).resolves.toBe(true);
		expect(fetchPage).toHaveBeenCalledWith(window.location.href, expect.objectContaining({ cache: 'no-store' }));
		const stylesheets = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
		expect(stylesheets.map((link) => new URL(link.href).pathname)).toEqual([FIXTURE_STYLESHEET]);
		expect(getComputedStyle(document.documentElement).backgroundColor).toBe('rgb(12, 34, 56)');
	});

	it('keeps a refreshed module when the server cannot render the page, so the next edit retries', async () => {
		vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		vi.spyOn(window, 'fetch').mockResolvedValue(new Response('render failed', { status: 500 }));
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const running = moduleUrl('export function Gauge() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export function Gauge() { return 1; }', 2))).resolves.toBe(true);
	});

	it('registers one handler for every version of a module', () => {
		const first = moduleUrl('export function Badge() { return null; }', 1);
		acceptModule(first);
		acceptModule(moduleUrl('export function Badge() { return null; }', 1));

		expect(getHmrHandlers(first)).toHaveLength(1);
	});
});
