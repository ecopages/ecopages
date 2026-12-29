import { describe, expect, it, vi } from 'vitest';
import { stubBasePath } from '../../core/src/utils/base-path.test-utils.ts';
import { ECO_DOCUMENT_OWNER_ATTRIBUTE, getEcoNavigationRuntime } from '@ecopages/core/client';
import { createRouter } from '../src/client/eco-router';
import {
	htmlFetchResponse,
	installEcoRouterTestHooks,
	nextFrame,
	type EcoRouterTestFixtures,
} from './eco-router.harness';

describe('EcoRouter', () => {
	const fixtures: EcoRouterTestFixtures = {
		router: null,
		fetchSpy: null,
	};

	installEcoRouterTestHooks(fixtures);

	describe('navigate() under a Base Path', () => {
		it('loads a URL outside the Base Path as a full document, with no fetch', async () => {
			stubBasePath('/sub');
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });

			await fixtures.router.navigate('/other-app/page');

			expect(reloadDocument).toHaveBeenCalledWith(`${window.location.origin}/other-app/page`);
			expect(fixtures.fetchSpy).not.toHaveBeenCalled();
		});
	});

	describe('Lifecycle Events', () => {
		it('should swap directly into a React-owned document when document ownership changes', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			const reactHtml = [
				`<html ${ECO_DOCUMENT_OWNER_ATTRIBUTE}="react-router">`,
				'<head>',
				'</head>',
				'<body><main>React Route</main></body>',
				'</html>',
			].join('');
			fixtures.fetchSpy?.mockResolvedValueOnce(htmlFetchResponse(reactHtml));

			const pushStateSpy = vi.spyOn(window.history, 'pushState');
			const afterSwapSpy = vi.fn();
			document.addEventListener('eco:after-swap', afterSwapSpy);

			try {
				await fixtures.router.navigate('/react-content');

				expect(reloadDocument).not.toHaveBeenCalled();
				expect(pushStateSpy).toHaveBeenCalledWith(null, '', expect.stringContaining('/react-content'));
				expect(afterSwapSpy).toHaveBeenCalled();
				expect(document.documentElement.getAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE)).toBe('react-router');
				expect(document.body.innerHTML).toContain('React Route');
				expect(getEcoNavigationRuntime().getOwnerState().owner).toBe('react-router');
			} finally {
				document.removeEventListener('eco:after-swap', afterSwapSpy);
				pushStateSpy.mockRestore();
			}
		});

		it('should clean up the active React page root before accepting a delegated handoff to browser-router', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			const originalDocumentOwner = document.documentElement.getAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
			document.documentElement.setAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE, 'react-router');
			const cleanupSpy = vi.fn();
			const unregister = getEcoNavigationRuntime().register({
				owner: 'react-router',
				cleanupBeforeHandoff: cleanupSpy,
			});
			getEcoNavigationRuntime().claimOwnership('react-router');

			try {
				const handoffDocument = new DOMParser().parseFromString(
					'<html><body><main>Outside React</main></body></html>',
					'text/html',
				);

				await getEcoNavigationRuntime().requestHandoff({
					href: '/outside-react',
					finalHref: '/outside-react',
					direction: 'forward',
					source: 'react-router',
					targetOwner: 'browser-router',
					document: handoffDocument,
					html: '<html><body><main>Outside React</main></body></html>',
				});

				expect(cleanupSpy).toHaveBeenCalledTimes(1);
				expect(reloadDocument).not.toHaveBeenCalled();
				expect(document.body.innerHTML).toContain('Outside React');
				expect(getEcoNavigationRuntime().getOwnerState().owner).toBe('browser-router');
			} finally {
				if (originalDocumentOwner) {
					document.documentElement.setAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE, originalDocumentOwner);
				} else {
					document.documentElement.removeAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
				}
				unregister();
			}
		});

		it('swaps the page and logs the error when the runtime that owns the live document fails to release it', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			const failure = new Error('unmount failed');
			const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
			const navigation = getEcoNavigationRuntime();
			const unregister = navigation.register({
				owner: 'react-router',
				cleanupBeforeHandoff: () => {
					throw failure;
				},
			});
			navigation.claimOwnership('react-router');

			try {
				const html = '<html><body><main>Next page</main></body></html>';
				await navigation.requestHandoff({
					href: '/next-page',
					finalHref: '/next-page',
					direction: 'forward',
					source: 'react-router',
					targetOwner: 'browser-router',
					document: new DOMParser().parseFromString(html, 'text/html'),
					html,
				});

				expect(document.body.innerHTML).toContain('Next page');
				expect(reloadDocument).not.toHaveBeenCalled();
				expect(navigation.getOwnerState().owner).toBe('browser-router');
				expect(logged).toHaveBeenCalledWith('[ecopages] Releasing the outgoing page failed:', failure);
			} finally {
				logged.mockRestore();
				unregister();
			}
		});

		it('loads the document when a handoff fails', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			const failure = new DOMException('Attempt to use history.pushState() more than 100 times', 'SecurityError');
			const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
			const pushState = vi.spyOn(window.history, 'pushState').mockImplementation(() => {
				throw failure;
			});
			const html = '<html><body><main>Next page</main></body></html>';

			try {
				const accepted = await getEcoNavigationRuntime().requestHandoff({
					href: '/next-page',
					finalHref: '/next-page',
					direction: 'forward',
					source: 'react-router',
					targetOwner: 'browser-router',
					document: new DOMParser().parseFromString(html, 'text/html'),
					html,
				});

				expect(accepted).toBe(true);
				expect(logged).toHaveBeenCalledWith('[ecopages] Navigation failed:', failure);
				expect(reloadDocument).toHaveBeenCalledExactlyOnceWith(
					new URL('/next-page', window.location.href).href,
				);
			} finally {
				pushState.mockRestore();
				logged.mockRestore();
			}
		});

		it('should dispatch before-swap, after-swap and page-load for a navigation', async () => {
			const seen: Array<{ type: string; detail: Record<string, unknown>; incomingText: string | null }> = [];
			const names = ['eco:before-swap', 'eco:after-swap', 'eco:page-load'];
			vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback): number => {
				callback(performance.now());
				return 1;
			});
			fixtures.router = createRouter();
			const record = (event: Event) => {
				const detail = (event as CustomEvent).detail;
				if (detail.url.pathname !== '/event-test') return;
				seen.push({
					type: event.type,
					detail,
					incomingText: (detail.newDocument as Document | undefined)?.body.textContent ?? null,
				});
			};
			for (const name of names) document.addEventListener(name, record);

			try {
				await fixtures.router.navigate('/event-test');

				expect(seen.map((entry) => entry.type)).toEqual(names);
				const [beforeSwap, afterSwap] = seen;
				expect(beforeSwap!.incomingText).toContain('New Content');
				expect(typeof beforeSwap!.detail.reload).toBe('function');
				expect((afterSwap!.detail.url as URL).pathname).toBe('/event-test');
				expect(afterSwap!.detail.direction).toBe('forward');
			} finally {
				for (const name of names) document.removeEventListener(name, record);
			}
		});

		it('should dispatch page-load after a committed navigation on a real animation frame', async () => {
			fixtures.router = createRouter();
			const pageLoadSpy = vi.fn();
			document.addEventListener('eco:page-load', pageLoadSpy);

			try {
				await fixtures.router.navigate('/real-frame');

				await vi.waitFor(() => {
					const paths = pageLoadSpy.mock.calls.map(([event]) => (event as CustomEvent).detail.url.pathname);
					expect(paths.filter((path) => path === '/real-frame')).toHaveLength(1);
				});
			} finally {
				document.removeEventListener('eco:page-load', pageLoadSpy);
			}
		});

		it('should dispatch page-load on the first load', async () => {
			const pageLoadSpy = vi.fn();
			document.addEventListener('eco:page-load', pageLoadSpy);

			try {
				fixtures.router = createRouter();

				await vi.waitFor(() => expect(pageLoadSpy).toHaveBeenCalledTimes(1));
				const detail = (pageLoadSpy.mock.calls[0]![0] as CustomEvent).detail;
				expect((detail.url as URL).href).toBe(window.location.href);
			} finally {
				document.removeEventListener('eco:page-load', pageLoadSpy);
			}
		});

		it('should skip page-load only for a navigation superseded before its frame runs', async () => {
			fixtures.router = createRouter();
			const frames: FrameRequestCallback[] = [];
			vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback): number => {
				frames.push(callback);
				return frames.length;
			});
			const paths: string[] = [];
			const record = (event: Event) => {
				const { pathname } = (event as CustomEvent).detail.url as URL;
				if (pathname !== '/') paths.push(pathname);
			};
			document.addEventListener('eco:page-load', record);

			try {
				await fixtures.router.navigate('/first');
				await fixtures.router.navigate('/second');
				for (const frame of frames) frame(performance.now());

				expect(paths).toEqual(['/second']);
			} finally {
				document.removeEventListener('eco:page-load', record);
			}
		});

		it('should run the swap inside startViewTransition when the incoming page has named elements', async () => {
			fixtures.router = createRouter();
			const startViewTransition = vi.spyOn(document, 'startViewTransition');
			fixtures.fetchSpy?.mockImplementation(async () =>
				htmlFetchResponse('<html><head></head><body><h1 data-view-transition="title">Next</h1></body></html>'),
			);

			await fixtures.router.navigate('/with-transition');

			expect(startViewTransition).toHaveBeenCalledTimes(1);
			expect(document.body.textContent).toContain('Next');
		});

		it('should connect an incoming custom element with a property set during before-swap', async () => {
			const seen: unknown[] = [];
			class BeforeSwapHost extends HTMLElement {
				declare engine: unknown;
				connectedCallback() {
					seen.push(this.engine);
				}
			}
			if (!customElements.get('test-before-swap-host')) {
				customElements.define('test-before-swap-host', BeforeSwapHost);
			}
			fixtures.router = createRouter();
			fixtures.fetchSpy?.mockResolvedValueOnce(
				htmlFetchResponse(
					'<html><head></head><body><test-before-swap-host></test-before-swap-host></body></html>',
				),
			);
			const engine = { name: 'engine' };
			const handler = (event: Event) => {
				const { newDocument } = (event as CustomEvent<{ newDocument: Document }>).detail;
				(newDocument.querySelector('test-before-swap-host') as BeforeSwapHost).engine = engine;
			};
			document.addEventListener('eco:before-swap', handler);

			try {
				await fixtures.router.navigate('/property-handoff');

				expect(seen).toEqual([engine]);
			} finally {
				document.removeEventListener('eco:before-swap', handler);
			}
		});

		it('should hard-navigate when before-swap requests reload', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			await nextFrame();
			const afterSwapSpy = vi.fn();
			const pageLoadSpy = vi.fn();
			const handler = (e: Event) => {
				(e as CustomEvent).detail.reload();
			};

			document.addEventListener('eco:before-swap', handler);
			document.addEventListener('eco:after-swap', afterSwapSpy);
			document.addEventListener('eco:page-load', pageLoadSpy);

			try {
				await fixtures.router.navigate('/reload-requested');

				expect(reloadDocument).toHaveBeenCalledTimes(1);
				expect(reloadDocument).toHaveBeenCalledWith(expect.stringContaining('/reload-requested'));
				expect(afterSwapSpy).not.toHaveBeenCalled();
				expect(pageLoadSpy).not.toHaveBeenCalled();
			} finally {
				document.removeEventListener('eco:before-swap', handler);
				document.removeEventListener('eco:after-swap', afterSwapSpy);
				document.removeEventListener('eco:page-load', pageLoadSpy);
			}
		});
	});
});
