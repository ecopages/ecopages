import RefreshRuntime from 'react-refresh/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHmrHandlers } from '../../../../../core/src/hmr/client/hmr-handler-registry.ts';
import { BUILD_ERROR_OVERLAY_ID } from '../../../../../core/src/hmr/client/build-error-overlay.ts';
import { resetBuildErrors } from '../../../../../core/src/hmr/client/build-error-presentation.ts';
import { getHmrUpdateBatch, recordHmrUpdateBatch } from '../../../../../core/src/hmr/client/hmr-update-batch.ts';
import { clearPageRootFailure, markPageRootFailed } from '../../hydration/browser/page-root-failure.ts';
import { acceptModule, registerComponent, registerComponentRender } from './refresh-runtime.ts';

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

/**
 * @remarks
 * Each test applies the updates of its own batch of HMR events, so each refetches the page; see
 * `refetchServerRender`.
 */
beforeEach(() => {
	recordHmrUpdateBatch(getHmrUpdateBatch() + 1);
	serveHead('');
});

afterEach(() => {
	clearPageRootFailure();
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

	it('refreshes a module whose exports are components registered with React Refresh', async () => {
		const performReactRefresh = vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		const source = (version: number) =>
			`export const Card = (() => { const component = () => ${version}; return component; })();`;
		const running = moduleUrl(source(1), 1);
		const next = moduleUrl(source(2), 2);
		RefreshRuntime.register(
			((await import(/* @vite-ignore */ running)) as { Card: unknown }).Card,
			'registered-card Card',
		);
		RefreshRuntime.register(
			((await import(/* @vite-ignore */ next)) as { Card: unknown }).Card,
			'registered-card Card',
		);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(next)).resolves.toBe(true);
		expect(performReactRefresh).toHaveBeenCalledOnce();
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

	it('refreshes only once the head of the server render applies and its document is published', async () => {
		const pageWindow = window as Window & { __ECO_PAGES__?: { page?: { document?: Document } } };
		pageWindow.__ECO_PAGES__ = { page: {} };
		serveHead(`<title>Refetched</title><link rel="stylesheet" href="${FIXTURE_STYLESHEET}">`);
		const seenAtRefresh: Array<{ title: string; published: string | undefined; stylesheets: number }> = [];
		vi.spyOn(RefreshRuntime, 'performReactRefresh').mockImplementation(() => {
			seenAtRefresh.push({
				title: document.title,
				published: pageWindow.__ECO_PAGES__?.page?.document?.title,
				stylesheets: document.head.querySelectorAll('link[rel="stylesheet"]').length,
			});
			return null;
		});
		const running = moduleUrl('export function Ordered() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		try {
			await expect(handler!(moduleUrl('export function Ordered() { return 1; }', 2))).resolves.toBe(true);
			expect(seenAtRefresh).toEqual([{ title: 'Refetched', published: 'Refetched', stylesheets: 1 }]);
		} finally {
			delete pageWindow.__ECO_PAGES__;
		}
	});

	it('keeps a refreshed module and shows the error when the server cannot render the page, so the next edit retries', async () => {
		vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		vi.spyOn(window, 'fetch').mockResolvedValue(new Response('render failed', { status: 500 }));
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const running = moduleUrl('export function Gauge() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export function Gauge() { return 1; }', 2))).resolves.toBe(true);
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toContain('500');
		resetBuildErrors();
	});

	it('refreshes, then declines, while the Page root waits for a render after an error, so the Page update renders the fix', async () => {
		const performReactRefresh = vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		markPageRootFailed();
		const running = moduleUrl('export function Failed() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export function Failed() { return 1; }', 2))).resolves.toBe(false);
		expect(performReactRefresh).toHaveBeenCalledOnce();
	});

	it('applies a refresh that makes the Page root fail, since the error is its result', async () => {
		vi.spyOn(RefreshRuntime, 'performReactRefresh').mockImplementation(() => {
			markPageRootFailed();
			return null;
		});
		const running = moduleUrl('export function Throwing() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export function Throwing() { return 1; }', 2))).resolves.toBe(true);
	});

	it('registers one handler for every version of a module', () => {
		const first = moduleUrl('export function Badge() { return null; }', 1);
		acceptModule(first);
		acceptModule(moduleUrl('export function Badge() { return null; }', 1));

		expect(getHmrHandlers(first)).toHaveLength(1);
	});
});

describe('registerComponent', () => {
	/** A render function signed with the hooks `key`, as the refresh transform signs one. */
	function signedRender(key: string): () => unknown {
		const render = () => null;
		RefreshRuntime.createSignatureFunctionForTransform()(render, key);
		return render;
	}

	/** Declares `EcoCard` as compiled code does: its render is recorded, then the component `eco.component` returns. */
	function declare(version: number, hooksKey: string): unknown {
		const moduleUrl = `/assets/__eco_dev__/components/eco-card.js?t=${version}`;
		const render = registerComponentRender(moduleUrl, 'EcoCard', signedRender(hooksKey));
		return registerComponent(moduleUrl, 'EcoCard', () => render());
	}

	it('registers each version of a component in the family of its module and name', () => {
		const first = declare(1, 'useState{[count, setCount](0)}');
		const second = declare(2, 'useState{[count, setCount](0)}');

		expect(RefreshRuntime.getFamilyByType(first)).toBeDefined();
		expect(RefreshRuntime.getFamilyByType(second)).toBe(RefreshRuntime.getFamilyByType(first));
		expect([...(RefreshRuntime.performReactRefresh()?.updatedFamilies ?? [])]).toContain(
			RefreshRuntime.getFamilyByType(first),
		);
	});

	it('gives a component the hooks of its render, so a change of hooks resets its state', () => {
		const first = declare(3, 'useState{[count, setCount](0)}');
		RefreshRuntime.performReactRefresh();
		declare(4, "useState{[count, setCount](0)}\nuseState{[suffix]('')}");

		expect([...(RefreshRuntime.performReactRefresh()?.staleFamilies ?? [])]).toContain(
			RefreshRuntime.getFamilyByType(first),
		);
	});
});
