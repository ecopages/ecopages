import { describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { getEcoNavigationRuntime } from '@ecopages/core/client';
import { createRouter } from '../src/client/eco-router';
import {
	createDeferred,
	createLink,
	htmlFetchResponse,
	installEcoRouterTestHooks,
	nextFrame,
	type EcoRouterTestFixtures,
	waitForNavigation,
} from './eco-router.harness';
import { stageStylesheets } from '../../core/src/router/client/staged-stylesheets.test-fixtures.ts';

describe('EcoRouter', () => {
	const fixtures: EcoRouterTestFixtures = {
		router: null,
		fetchSpy: null,
	};

	installEcoRouterTestHooks(fixtures);

	describe('History Management', () => {
		it('should not update history when updateHistory is false', async () => {
			fixtures.router = createRouter({ updateHistory: false });
			const pushStateSpy = vi.spyOn(window.history, 'pushState');
			const replaceStateSpy = vi.spyOn(window.history, 'replaceState');

			await fixtures.router.navigate('/no-history-test');

			expect(pushStateSpy).not.toHaveBeenCalled();
			expect(replaceStateSpy).not.toHaveBeenCalled();
		});

		it('should handle popstate events for back/forward navigation', async () => {
			fixtures.router = createRouter();
			const fetchCalled = new Promise((resolve) => {
				fixtures.fetchSpy?.mockImplementationOnce(async () => {
					resolve(true);
					return htmlFetchResponse('<html><body>Popstate Content</body></html>');
				});
			});

			window.history.pushState({}, '', '/popstate-test');
			window.history.pushState({}, '', '/popstate-later');

			window.history.back();
			await fetchCalled;
			await waitForNavigation();

			expect(window.location.pathname).toBe('/popstate-test');
			expect(fixtures.fetchSpy).toHaveBeenCalledWith(
				expect.stringContaining('/popstate-test'),
				expect.anything(),
			);
			expect(document.body.innerHTML).toContain('Popstate Content');
		});
	});

	describe('A fragment of the shown page', () => {
		function nextPopState(): Promise<void> {
			return new Promise((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
		}

		function appendTarget(): HTMLElement {
			const target = document.createElement('main');
			target.id = 'target';
			target.tabIndex = -1;
			document.body.append(target);
			return target;
		}

		it('is left to the browser after a script changed the URL', async () => {
			window.history.replaceState({}, '', '/login?error=x');
			fixtures.router = createRouter();
			window.history.replaceState({}, '', '/login');
			const link = createLink({ href: '#target' });
			const target = appendTarget();

			await userEvent.click(link);
			await nextFrame();

			expect(window.location.hash).toBe('#target');
			expect(document.activeElement).toBe(target);
			expect(fixtures.fetchSpy).not.toHaveBeenCalled();
		});

		it.each([
			{ name: 'without a click', click: false },
			{ name: 'after a click on the fragment that a script cancelled', click: true },
		])('loads the page on back from an entry that a script pushed, $name', async ({ click }) => {
			window.history.replaceState({}, '', '/products#target');
			fixtures.router = createRouter();
			const link = createLink({ href: '#target' });
			link.addEventListener('click', (event) => event.preventDefault());
			if (click) await userEvent.click(link);
			window.history.pushState({}, '', '/products?color=red');

			await Promise.all([waitForNavigation(), Promise.resolve(window.history.back())]);

			expect(window.location.pathname + window.location.search + window.location.hash).toBe('/products#target');
			expect(fixtures.fetchSpy).toHaveBeenCalledWith(expect.stringContaining('/products'), expect.anything());
			expect(document.body.innerHTML).toContain('New Content');
		});

		it('is left to the browser when followed, followed again and left with back', async () => {
			fixtures.router = createRouter();
			const link = createLink({ href: '#target' });
			const target = appendTarget();

			for (const _visit of ['first', 'again']) {
				await userEvent.click(link);
				await nextFrame();
				expect(getEcoNavigationRuntime().hasPendingNavigationTransaction()).toBe(false);
				expect(document.activeElement).toBe(target);
			}

			await Promise.all([nextPopState(), Promise.resolve(window.history.back())]);

			expect(window.location.hash).toBe('');
			expect(getEcoNavigationRuntime().hasPendingNavigationTransaction()).toBe(false);
			expect(target.isConnected).toBe(true);
			expect(fixtures.fetchSpy).not.toHaveBeenCalled();
		});

		it('loads the page when it is reached from another page', async () => {
			fixtures.router = createRouter();
			window.history.pushState({}, '', '/article#part');
			await fixtures.router.navigate('/other');

			await Promise.all([waitForNavigation(), Promise.resolve(window.history.back())]);

			expect(window.location.pathname + window.location.hash).toBe('/article#part');
			expect(fixtures.fetchSpy).toHaveBeenLastCalledWith(expect.stringContaining('/article'), expect.anything());
		});
	});

	describe('A page that redirects to another site', () => {
		function redirectToOtherSite() {
			fixtures.fetchSpy?.mockImplementation(async () => {
				const response = htmlFetchResponse('<html><body>Other site</body></html>');
				Object.defineProperty(response, 'url', { value: 'https://other.test/page' });
				return response;
			});
		}

		it('loads the document for a link', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			redirectToOtherSite();

			await fixtures.router.navigate('/leave');

			expect(reloadDocument).toHaveBeenCalledExactlyOnceWith(new URL('/leave', window.location.origin).href);
			expect(document.body.innerHTML).not.toContain('Other site');
		});

		it('loads the document for back', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			redirectToOtherSite();
			window.history.pushState({}, '', '/leave');
			window.history.pushState({}, '', '/later');

			window.history.back();

			await vi.waitFor(() => expect(reloadDocument).toHaveBeenCalledOnce(), { interval: 1 });
			expect(reloadDocument).toHaveBeenCalledWith(new URL('/leave', window.location.origin).href);
			expect(document.body.innerHTML).not.toContain('Other site');
		});
	});

	describe('Error Handling', () => {
		it('should silently handle aborted navigation', async () => {
			fixtures.router = createRouter();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const abortError = new Error('Aborted');
			abortError.name = 'AbortError';
			fixtures.fetchSpy?.mockRejectedValueOnce(abortError);

			await fixtures.router.navigate('/abort-test');

			expect(consoleSpy).not.toHaveBeenCalled();
			consoleSpy.mockRestore();
		});

		it('should load the document without an error log when the server answers a link with an error status', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			fixtures.fetchSpy?.mockResolvedValueOnce(
				new Response('<html><body>Forbidden</body></html>', {
					status: 403,
					headers: { 'Content-Type': 'text/html; charset=utf-8' },
				}),
			);

			await fixtures.router.navigate('/guarded');

			expect(reloadDocument).toHaveBeenCalledExactlyOnceWith(new URL('/guarded', window.location.origin).href);
			expect(consoleSpy).not.toHaveBeenCalled();
			expect(document.body.innerHTML).not.toContain('Forbidden');
		});

		it('should log a failed request and load the document', async () => {
			const reloadDocument = vi.fn();
			fixtures.router = createRouter({ reloadDocument });
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const failure = new TypeError('Failed to fetch');
			fixtures.fetchSpy?.mockRejectedValueOnce(failure);

			await fixtures.router.navigate('/unreachable');

			expect(reloadDocument).toHaveBeenCalledExactlyOnceWith(
				new URL('/unreachable', window.location.origin).href,
			);
			expect(consoleSpy).toHaveBeenCalledExactlyOnceWith('[ecopages] Navigation failed:', failure);
		});

		it('should silently ignore stale navigation failures that surface as generic fetch errors', async () => {
			fixtures.router = createRouter();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			fixtures.fetchSpy?.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
				if (url.toString().includes('/first-page')) {
					return new Promise((_, reject) => {
						init?.signal?.addEventListener('abort', () => reject(new TypeError('Failed to fetch')), {
							once: true,
						});
					});
				}

				return Promise.resolve(htmlFetchResponse('<html><body>Second</body></html>'));
			});

			void fixtures.router.navigate('/first-page');
			await vi.waitFor(() => expect(fixtures.fetchSpy).toHaveBeenCalledOnce(), { interval: 1 });
			await fixtures.router.navigate('/second-page');

			expect(consoleSpy).not.toHaveBeenCalled();
			expect(document.body.innerHTML).toContain('Second');
			consoleSpy.mockRestore();
		});
	});

	describe('Navigation Abort', () => {
		it('should abort previous fetch when new navigation starts', async () => {
			fixtures.router = createRouter();

			let abortSignal: AbortSignal | undefined;

			fixtures.fetchSpy?.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
				if (url.toString().includes('/first-page')) {
					abortSignal = init?.signal ?? undefined;
					return new Promise(() => {});
				}
				return Promise.resolve(htmlFetchResponse('<html><body>Second</body></html>'));
			});

			fixtures.router.navigate('/first-page');
			await vi.waitFor(() => expect(fixtures.fetchSpy).toHaveBeenCalledOnce(), { interval: 1 });

			expect(abortSignal?.aborted).toBe(false);

			await fixtures.router.navigate('/second-page');

			expect(abortSignal?.aborted).toBe(true);
		});

		it('should ignore stale DOM swaps when a newer navigation finishes first', async () => {
			fixtures.router = createRouter({ viewTransitions: false });
			const afterSwapSpy = vi.fn();
			const staged = stageStylesheets((link) => link.href.includes('/slow.css'));
			document.addEventListener('eco:after-swap', afterSwapSpy);

			fixtures.fetchSpy?.mockImplementation((url: string | URL | Request) => {
				if (url.toString().includes('/slow-page')) {
					return Promise.resolve(
						htmlFetchResponse(
							'<html><head><link rel="stylesheet" href="/slow.css"></head><body><div id="content">Slow Content</div></body></html>',
						),
					);
				}

				return Promise.resolve(
					htmlFetchResponse('<html><body><div id="content">Fast Content</div></body></html>'),
				);
			});

			try {
				const slowNavigation = fixtures.router.navigate('/slow-page-stylesheet-race');
				await vi.waitFor(() => expect(staged.links).toHaveLength(1));
				await fixtures.router.navigate('/fast-page-stylesheet-race');
				staged.finish(staged.links[0]!);
				await slowNavigation;

				expect(document.body.innerHTML).toContain('Fast Content');
				expect(document.body.innerHTML).not.toContain('Slow Content');
				expect(afterSwapSpy.mock.calls.map(([event]) => (event as CustomEvent).detail.url.href)).toEqual([
					window.location.href,
				]);
			} finally {
				staged.stop();
				document.removeEventListener('eco:after-swap', afterSwapSpy);
			}
		});

		it('should abort in-flight browser-router navigation when the coordinator cleans it up for handoff', async () => {
			fixtures.router = createRouter({ viewTransitions: false });
			const slowPage = createDeferred();

			fixtures.fetchSpy?.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
				if (url.toString().includes('/slow-page')) {
					return new Promise<Response>((resolve, reject) => {
						init?.signal?.addEventListener(
							'abort',
							() => reject(new DOMException('Aborted', 'AbortError')),
							{
								once: true,
							},
						);
						slowPage.promise.then(() => {
							resolve(
								htmlFetchResponse('<html><body><div id="content">Slow Content</div></body></html>'),
							);
						});
					});
				}

				return Promise.resolve(
					htmlFetchResponse('<html><body><div id="content">Fast Content</div></body></html>'),
				);
			});

			const slowNavigation = fixtures.router.navigate('/slow-page');
			await vi.waitFor(() => expect(fixtures.fetchSpy).toHaveBeenCalledOnce(), { interval: 1 });
			getEcoNavigationRuntime().cleanupOwner('browser-router');
			slowPage.resolve();
			await slowNavigation;

			expect(document.body.innerHTML).not.toContain('Slow Content');
		});
	});
});
