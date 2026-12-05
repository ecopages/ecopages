import { clearPageState } from '../../integrations/react/src/hydration/browser/page-runtime.ts';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createElement } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { cleanupPageRoot, getPageState } from '@ecopages/react/page-runtime';
import { startPageHydration } from '@ecopages/react/page-hydration';
import { createRouter } from '../../browser-router/src/client/index.ts';
import { ECO_DOCUMENT_OWNER_ATTRIBUTE, getEcoDocumentOwner, getEcoNavigationRuntime } from '@ecopages/core/client';
import {
	resetEcoNavigationRuntime,
	type EcoNavigationHandoffRequest,
} from '../../core/src/router/client/navigation-coordinator.ts';
import { EcoRouter, PageContent } from '../src/router.ts';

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

function createRouterTree(Page: ReturnType<typeof createLinkPage>) {
	const props = {
		page: Page,
		pageProps: {},
		options: { viewTransitions: false },
		children: createElement(PageContent),
	};
	return createElement(EcoRouter, props);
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
});
