import { clearPageState } from '../hydration/browser/page-runtime.ts';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createElement, use, useEffect, useState, type ComponentType } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { cleanupPageRoot, getPageState } from '../hydration/browser/page-runtime.ts';
import { startPageHydration } from '../hydration/browser/page-hydration.ts';
import { createRouter } from '../../../../browser-router/src/client/index.ts';
import {
	ECO_DOCUMENT_OWNER_ATTRIBUTE,
	getEcoDocumentOwner,
	getEcoNavigationRuntime,
	registerRerunScript,
} from '@ecopages/core/client';
import {
	resetEcoNavigationRuntime,
	type EcoNavigationHandoffRequest,
} from '../../../../core/src/router/client/navigation-coordinator.ts';
import { EcoRouter, PageContent } from './router.ts';
import { createDeferred } from './react-router.test-helpers.ts';

/**
 * Black-box cross-runtime navigation handoff tests.
 *
 * browser-router → react-router is covered by
 * `packages/browser-router/test/eco-router.lifecycle.test.browser.ts`
 * ("should swap directly into a React-owned document when document ownership changes").
 */

const PAGE_DATA_SCRIPT_ID = '__ECO_PAGE_DATA__';

function htmlPageResponse(body: string, init: ResponseInit = {}): Response {
	return new Response(body, {
		status: 200,
		...init,
		headers: {
			'Content-Type': 'text/html; charset=utf-8',
			...(init.headers ?? {}),
		},
	});
}

function createLinkPage(name: string, href: string, label: string) {
	const Component = () =>
		createElement(
			'div',
			{ 'data-testid': `${name}-page` },
			createElement('a', { href, 'data-testid': `${name}-link` }, label),
		);
	Component.displayName = name;
	return Component;
}

function createRouterTree(Page: ComponentType) {
	const props = {
		page: Page as ComponentType<unknown>,
		pageProps: {},
		options: { viewTransitions: false },
		children: createElement(PageContent),
	};
	return createElement(EcoRouter, props);
}

function startRouterPage(Page: ComponentType, moduleUrl: string): void {
	startPageHydration({
		pageModuleUrl: moduleUrl,
		Page,
		runtime: { hydrateRoot },
		createTree: () => createRouterTree(Page),
		hasRouter: true,
		isMdx: false,
		hmr: { importPath: moduleUrl },
	});
}

/** The second Page: its server HTML says `server`, and only a React tree of its own turns that into `client`. */
function SecondPage() {
	const [renderedBy, setRenderedBy] = useState('server');
	useEffect(() => setRenderedBy('client'), []);
	return createElement(
		'div',
		{ 'data-testid': 'Second-page' },
		createElement(
			'p',
			{ 'data-testid': 'Second-rendered-by', 'data-view-transition': 'second', suppressHydrationWarning: true },
			renderedBy,
		),
		createElement('a', { href: '/browser-page', 'data-testid': 'Second-link' }, 'Outside'),
	);
}

const SECOND_PAGE_HTML =
	'<html data-eco-document-owner="react-router"><body><div data-testid="Second-page"><p data-testid="Second-rendered-by" data-view-transition="second">server</p><a href="/browser-page" data-testid="Second-link">Outside</a></div><script data-eco-rerun data-eco-script-id="react-page"></script></body></html>';

/** Runs `step` where the browser captures the page, after a view transition starts and before its update callback. */
function duringCapture(step: () => void | Promise<void>): void {
	vi.spyOn(document, 'startViewTransition').mockImplementation(((update: () => Promise<void>) => {
		const done = Promise.resolve().then(async () => {
			await step();
			await update();
		});
		return { ready: done, finished: done, updateCallbackDone: done };
	}) as unknown as typeof document.startViewTransition);
}

/**
 * Resolves once React ran the work every root had scheduled before the call.
 *
 * @remarks React runs roots in the order they scheduled work, so a root of its own that commits comes last.
 */
async function reactWorkDone(): Promise<void> {
	const marker = createRoot(document.createElement('div'));
	await new Promise<void>((resolve) => {
		const Marker = () => {
			useEffect(resolve, []);
			return null;
		};
		marker.render(createElement(Marker));
	});
	marker.unmount();
}

function Counter() {
	const [count, setCount] = useState(0);
	return createElement(
		'button',
		{ type: 'button', 'data-testid': 'counter', onClick: () => setCount((value) => value + 1) },
		String(count),
	);
}

/** Starts a Page whose router has not registered yet, so it owns the document but cannot navigate or reload. */
async function startCounterPage(): Promise<void> {
	document.documentElement.setAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE, 'react-router');
	document.body.innerHTML = '<button type="button" data-testid="counter">0</button>';
	startPageHydration({
		pageModuleUrl: '/counter.js',
		Page: Counter,
		runtime: { hydrateRoot },
		createTree: () => createElement(Counter),
		hasRouter: true,
		isMdx: false,
		hmr: { importPath: '/counter.js' },
	});
	await vi.waitFor(() => expect(document.body.hasAttribute('data-eco-hydrated')).toBe(true));
}

async function expectCounterWorks(): Promise<void> {
	document.querySelector<HTMLElement>('[data-testid="counter"]')!.click();
	await vi.waitFor(() => expect(document.querySelector('[data-testid="counter"]')?.textContent).toBe('1'));
}

describe('React ↔ browser-router cross-runtime handoff', () => {
	let container: HTMLDivElement;
	let root: ReturnType<typeof createRoot> | undefined;

	beforeEach(() => {
		container = document.createElement('div');
		document.body.appendChild(container);
	});

	afterEach(() => {
		root?.unmount();
		root = undefined;
		cleanupPageRoot();
		resetEcoNavigationRuntime();
		container.parentNode?.removeChild(container);
		vi.restoreAllMocks();
		clearPageState();
	});

	describe('React → browser-router', () => {
		it('delegates fetched non-React documents through the shared coordinator', async () => {
			const outsideHtml = '<html><body><main>Outside React</main></body></html>';
			const handoffSpy = vi.fn(async (_request: EcoNavigationHandoffRequest) => true);
			const unregisterBrowserRouter = getEcoNavigationRuntime().register({
				owner: 'browser-router',
				handoffNavigation: handoffSpy,
			});

			vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(htmlPageResponse(outsideHtml));

			const Page = createLinkPage('LeaveReact', '/outside-react', 'outside');
			root = createRoot(container);
			root.render(createRouterTree(Page));

			await vi.waitFor(() => {
				expect(getEcoNavigationRuntime().getOwnerState().owner).toBe('react-router');
			});

			const link = container.querySelector('[data-testid="LeaveReact-link"]') as HTMLAnchorElement | null;
			expect(link).not.toBeNull();
			await userEvent.click(link as HTMLAnchorElement);

			await vi.waitFor(() => {
				expect(handoffSpy).toHaveBeenCalledTimes(1);
			});

			const handoffRequest = handoffSpy.mock.calls[0]?.[0];
			expect(handoffRequest).toEqual(
				expect.objectContaining({
					href: '/outside-react',
					finalHref: '/outside-react',
					direction: 'forward',
					source: 'react-router',
					targetOwner: 'browser-router',
					document: expect.any(Document),
					html: outsideHtml,
				}),
			);

			const handedOffDocument = handoffRequest?.document as Document;
			expect(getEcoDocumentOwner(handedOffDocument)).toBeNull();
			expect(handedOffDocument.documentElement.hasAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE)).toBe(false);
			expect(handedOffDocument.getElementById(PAGE_DATA_SCRIPT_ID)).toBeNull();
			expect(handedOffDocument.body.innerHTML).toContain('Outside React');

			unregisterBrowserRouter();
		});
		it('hands a fetched Page to browser-router without a document load', async () => {
			const navigation = getEcoNavigationRuntime();
			const initialUrl = window.location.href;
			const originalDocument = document;
			document.documentElement.setAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE, 'react-router');
			document.body.innerHTML =
				'<div data-testid="LeaveReact-page"><a href="/browser-page" data-testid="LeaveReact-link">Outside</a></div>';

			const browserRouter = createRouter({ prefetch: false, viewTransitions: false });
			try {
				const fetchPage = vi
					.spyOn(window, 'fetch')
					.mockImplementation(async () =>
						htmlPageResponse(
							'<html data-eco-document-owner="browser-router"><body><main>Browser Page</main></body></html>',
						),
					);
				const Page = createLinkPage('LeaveReact', '/browser-page', 'Outside');
				startPageHydration({
					pageModuleUrl: '/react-page.js',
					Page,
					runtime: { hydrateRoot },
					createTree: () => createRouterTree(Page),
					hasRouter: true,
					isMdx: false,
					hmr: { importPath: '/react-page.js' },
				});
				await vi.waitFor(() => {
					expect(document.body.hasAttribute('data-eco-hydrated')).toBe(true);
					expect(navigation.getOwnerState().canHandleSpaNavigation).toBe(true);
				});

				const link = document.querySelector<HTMLElement>('[data-testid="LeaveReact-link"]');
				if (!link) throw new Error('Missing React navigation link');
				await userEvent.click(link);

				await vi.waitFor(() => {
					expect(document.body.querySelector('main')?.textContent).toBe('Browser Page');
					expect(navigation.getOwnerState().owner).toBe('browser-router');
				});
				expect(document).toBe(originalDocument);
				expect(window.location.pathname).toBe('/browser-page');
				expect(fetchPage).toHaveBeenCalledOnce();
				expect(getPageState()).toBeUndefined();
				expect(document.body.hasAttribute('data-eco-hydrated')).toBe(false);
			} finally {
				cleanupPageRoot();
				browserRouter.stop();
				window.history.replaceState(null, '', initialUrl);
				document.documentElement.removeAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
				document.body.innerHTML = '';
			}
		});
	});

	describe('React → browser-router while the React Page starts', () => {
		const pageData = new Promise<string>(() => {});
		const LeavingPage = createLinkPage('Leaving', '/browser-page', 'Outside');
		const LoadingPage = () => createElement('p', null, use(pageData));

		it.each([
			{ state: 'has just rendered', Page: LeavingPage },
			{ state: 'waits for data with no Suspense boundary', Page: LoadingPage },
		])('keeps the next page when the React Page $state', async ({ Page }) => {
			const initialUrl = window.location.href;
			document.documentElement.setAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE, 'react-router');
			document.body.innerHTML =
				'<div data-testid="Leaving-page"><a href="/browser-page" data-testid="Leaving-link">Outside</a></div>';
			vi.spyOn(window, 'fetch').mockImplementation(async () =>
				htmlPageResponse('<html><body><main data-view-transition="main">Browser Page</main></body></html>'),
			);
			const browserRouter = createRouter({ prefetch: false });
			try {
				duringCapture(() => startRouterPage(Page, '/leaving.js'));
				document.querySelector<HTMLElement>('[data-testid="Leaving-link"]')!.click();
				await vi.waitFor(() => expect(getEcoNavigationRuntime().getOwnerState().owner).toBe('browser-router'));
				await vi.waitFor(() => expect(window.location.pathname).toBe('/browser-page'));

				await reactWorkDone();
				expect(document.body.querySelector('main')?.textContent).toBe('Browser Page');
			} finally {
				cleanupPageRoot();
				browserRouter.stop();
				window.history.replaceState(null, '', initialUrl);
				document.documentElement.removeAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
				document.body.innerHTML = '';
			}
		});
	});

	describe('React → React while the first Page hydrates', () => {
		it.each([
			{ start: 'while the second document loads', viewTransitions: false },
			{ start: 'while the browser captures the page for a named view transition', viewTransitions: true },
		])('starts the second Page when the first starts $start', async ({ viewTransitions }) => {
			const navigation = getEcoNavigationRuntime();
			const initialUrl = window.location.href;
			const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const uncaught: string[] = [];
			const recordUncaught = (event: ErrorEvent) => {
				uncaught.push(event.message);
				event.preventDefault();
			};
			window.addEventListener('error', recordUncaught);
			const First = createLinkPage('First', '/second-react', 'Second');
			const startFirstPage = async () => {
				startRouterPage(First, '/first.js');
				await vi.waitFor(() => expect(navigation.getOwnerState().canHandleSpaNavigation).toBe(true));
			};
			document.documentElement.setAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE, 'react-router');
			document.body.innerHTML =
				'<div data-testid="First-page"><a href="/second-react" data-testid="First-link">Second</a></div>';
			const unregisterBootstrap = registerRerunScript('react-page', () =>
				startRouterPage(SecondPage, '/second.js'),
			);
			const secondResponse = createDeferred<Response>();
			const fetchPage = vi.spyOn(window, 'fetch').mockImplementationOnce(() => secondResponse.promise);
			const browserRouter = createRouter({ prefetch: false, viewTransitions });

			try {
				document.querySelector<HTMLElement>('[data-testid="First-link"]')!.click();
				expect(fetchPage).toHaveBeenCalledOnce();

				if (viewTransitions) duringCapture(startFirstPage);
				else await startFirstPage();
				secondResponse.resolve(htmlPageResponse(SECOND_PAGE_HTML));
				await vi.waitFor(() => {
					expect(document.querySelector('[data-testid="Second-rendered-by"]')?.textContent).toBe('client');
					expect(getPageState()?.module).toBe('/second.js');
					expect(navigation.getOwnerState().canHandleSpaNavigation).toBe(true);
				});

				fetchPage.mockImplementation(async () =>
					htmlPageResponse('<html><body><main>Browser Page</main></body></html>'),
				);
				if (viewTransitions) duringCapture(() => {});
				document.querySelector<HTMLElement>('[data-testid="Second-link"]')!.click();
				await vi.waitFor(() => {
					expect(document.body.querySelector('main')?.textContent).toBe('Browser Page');
					expect(navigation.getOwnerState().owner).toBe('browser-router');
				});

				expect(uncaught).toEqual([]);
				expect(consoleError).not.toHaveBeenCalled();
			} finally {
				unregisterBootstrap();
				cleanupPageRoot();
				browserRouter.stop();
				window.removeEventListener('error', recordUncaught);
				window.history.replaceState(null, '', initialUrl);
				document.documentElement.removeAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
				document.body.innerHTML = '';
			}
		});
	});

	describe('a commit that does not replace the React Page', () => {
		it('leaves the Page working when a newer navigation starts while the browser captures it', async () => {
			const navigation = getEcoNavigationRuntime();
			const browserRouter = createRouter({ prefetch: false });
			const html = '<html><body><main data-view-transition="main">Browser Page</main></body></html>';
			try {
				await startCounterPage();
				const captured = vi.fn(() => {
					navigation.beginNavigationTransaction();
				});
				duringCapture(captured);

				await navigation.requestHandoff({
					href: '/browser-page',
					finalHref: '/browser-page',
					direction: 'forward',
					source: 'react-router',
					targetOwner: 'browser-router',
					document: new DOMParser().parseFromString(html, 'text/html'),
					html,
				});

				expect(captured).toHaveBeenCalledOnce();
				await expectCounterWorks();
			} finally {
				navigation.cancelCurrentNavigationTransaction();
				cleanupPageRoot();
				browserRouter.stop();
				document.documentElement.removeAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
				document.body.innerHTML = '';
			}
		});

		it('leaves the Page working when a reload in place needs a document load, which it does not allow', async () => {
			const reloadDocument = vi.fn();
			const browserRouter = createRouter({ prefetch: false, viewTransitions: false, reloadDocument });
			const requestReload = vi.fn((event: Event) =>
				(event as CustomEvent<{ reload: () => void }>).detail.reload(),
			);
			document.addEventListener('eco:before-swap', requestReload);
			vi.spyOn(window, 'fetch').mockImplementation(async () =>
				htmlPageResponse('<html><body><main>Browser Page</main></body></html>'),
			);
			try {
				await startCounterPage();

				await getEcoNavigationRuntime().reloadCurrentPage();

				expect(requestReload).toHaveBeenCalledOnce();
				expect(reloadDocument).not.toHaveBeenCalled();
				await expectCounterWorks();
			} finally {
				document.removeEventListener('eco:before-swap', requestReload);
				cleanupPageRoot();
				browserRouter.stop();
				document.documentElement.removeAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
				document.body.innerHTML = '';
			}
		});
	});
});
