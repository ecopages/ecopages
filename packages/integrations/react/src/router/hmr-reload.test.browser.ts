import { getPageState } from '../hydration/browser/page-runtime.ts';
import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { getEcoNavigationRuntime } from '@ecopages/core/client';
import {
	cacheNavigationHtml,
	getCachedNavigationHtml,
} from '../../../../core/src/router/client/navigation-document.ts';
import { EcoRouter, PageContent } from './router.ts';
import {
	createDeferred,
	createMockPageComponent,
	createMultiLinkPage,
	createNavigablePageHtml,
	createPageWithNamedLayout,
	renderAndFlushEffects,
	htmlPageResponse,
	useRouterTestEnvironment,
	waitUntil,
} from './react-router.test-helpers.ts';

describe('EcoRouter HMR Integration', () => {
	const ctx = useRouterTestEnvironment();

	it('reloads the current page through the navigation coordinator', async () => {
		const PageA = createMockPageComponent('PageA');
		const moduleUrl = new URL('./fixtures/reloaded-page.tsx', import.meta.url).toString();
		const mockHtml = `
			<html data-eco-document-owner="react-router">
				<body>
					<script id="__ECO_PAGE_DATA__" type="application/json">${JSON.stringify({
						schemaVersion: 2,
						moduleUrl,
						props: {},
					})}</script>
				</body>
			</html>
		`;
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(htmlPageResponse(mockHtml, { status: 200 }));

		ctx.root = createRoot(ctx.container);

		ctx.root.render(
			createElement(EcoRouter, {
				page: PageA,
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);

		await ctx.ready();
		await expect(getEcoNavigationRuntime().reloadCurrentPage({ clearCache: false })).resolves.toBe(true);
		await expect.element(ctx.container).toMatchTextContent('Reloaded page');
	});

	it('leaves the reload to the document when the Html template changed, which it does not render', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch');
		ctx.root = createRoot(ctx.container);
		ctx.root.render(
			createElement(EcoRouter, {
				page: createMockPageComponent('PageA'),
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);
		await ctx.ready();

		await expect(
			getEcoNavigationRuntime().reloadCurrentPage({ clearCache: true, documentChanged: true }),
		).resolves.toBe(false);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('reloads fresh HTML instead of reusing the navigation cache', async () => {
		const PageA = createMockPageComponent('PageA');
		const moduleUrl = new URL('./fixtures/page-from-props.tsx', import.meta.url).toString();
		const currentUrl = new URL('/notes', window.location.origin);
		window.history.replaceState(null, '', currentUrl);
		cacheNavigationHtml(currentUrl, createNavigablePageHtml(moduleUrl, { label: 'cached' }));
		const fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(htmlPageResponse(createNavigablePageHtml(moduleUrl, { label: 'fresh' })));

		ctx.root = createRoot(ctx.container);
		ctx.root.render(
			createElement(EcoRouter, {
				page: PageA,
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);

		await ctx.ready();
		await expect(getEcoNavigationRuntime().reloadCurrentPage({ clearCache: false })).resolves.toBe(true);

		await expect.element(page.getByTestId('page-label')).toMatchTextContent(/^fresh$/);
		expect(fetchSpy).toHaveBeenCalledOnce();
	});

	it('clears a cached redirect target when a reload requests cache clearing', async () => {
		const PageA = createMockPageComponent('PageA');
		const moduleUrl = new URL('./fixtures/page-from-props.tsx', import.meta.url).toString();
		const currentUrl = new URL('/notes', window.location.origin);
		const cachedFinalUrl = new URL('/previous-notes', currentUrl);
		window.history.replaceState(null, '', currentUrl);
		cacheNavigationHtml(currentUrl, createNavigablePageHtml(moduleUrl, { label: 'cached' }), cachedFinalUrl);
		const fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(htmlPageResponse(createNavigablePageHtml(moduleUrl, { label: 'fresh' })));

		ctx.root = createRoot(ctx.container);
		ctx.root.render(
			createElement(EcoRouter, {
				page: PageA,
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);

		await ctx.ready();
		await expect(getEcoNavigationRuntime().reloadCurrentPage({ clearCache: true })).resolves.toBe(true);

		await expect.element(page.getByTestId('page-label')).toMatchTextContent(/^fresh$/);
		expect(fetchSpy).toHaveBeenCalledOnce();
		expect(getCachedNavigationHtml(cachedFinalUrl)).toBeNull();
	});

	it('replays a queued fragment-clearing link after reloading a fragment URL', async () => {
		const Page = createMultiLinkPage('FragmentReload', [{ href: '/docs', label: 'clear-fragment' }]);
		const moduleUrl = new URL('./fixtures/page-from-props.tsx', import.meta.url).toString();
		window.history.replaceState(null, '', '/docs#install');
		const reloadResponse = createDeferred<Response>();
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_, init) => {
			if (init?.signal?.aborted) {
				return Promise.reject(new DOMException('Aborted', 'AbortError'));
			}
			if (fetchSpy.mock.calls.length === 1) return reloadResponse.promise;
			return Promise.resolve(htmlPageResponse(createNavigablePageHtml(moduleUrl, { label: 'queued' })));
		});

		ctx.root = createRoot(ctx.container);
		ctx.root.render(
			createElement(EcoRouter, {
				page: Page,
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);

		await ctx.ready();
		const pushStateSpy = vi.spyOn(window.history, 'pushState');
		const reloadPromise = getEcoNavigationRuntime().reloadCurrentPage({ clearCache: false });
		await waitUntil(() => expect(fetchSpy).toHaveBeenCalledOnce());
		const link = ctx.container.querySelector('[data-testid="FragmentReload-clear-fragment"]');
		expect(link).not.toBeNull();
		await userEvent.click(link as HTMLAnchorElement);
		reloadResponse.resolve(htmlPageResponse(createNavigablePageHtml(moduleUrl, { label: 'reloaded' })));

		await expect(reloadPromise).resolves.toBe(true);
		await waitUntil(() => expect(pushStateSpy).toHaveBeenCalledOnce());
		expect(pushStateSpy.mock.calls.map(([, , href]) => href)).toEqual([`${window.location.origin}/docs`]);
		expect(window.location.hash).toBe('');
		expect(fetchSpy).toHaveBeenCalledTimes(2);
		await expect.element(page.getByTestId('page-label')).toMatchTextContent(/^queued$/);
	});

	it('ignores coordinator reloads while a navigation is still in flight', async () => {
		const Page = createMultiLinkPage('BusyPage', [{ href: '/next', label: 'next-link' }]);
		const moduleUrl = new URL('./fixtures/page-from-props.tsx', import.meta.url).toString();
		let resolveFetch!: (response: Response) => void;
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
			() =>
				new Promise<Response>((resolve) => {
					resolveFetch = resolve;
				}),
		);

		ctx.root = createRoot(ctx.container);
		ctx.root.render(
			createElement(EcoRouter, {
				page: Page,
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);

		await ctx.ready();
		const link = ctx.container.querySelector('[data-testid="BusyPage-next-link"]') as HTMLAnchorElement | null;
		expect(link).not.toBeNull();
		await userEvent.click(link as HTMLAnchorElement);

		await waitUntil(() => expect(fetchSpy).toHaveBeenCalledOnce());
		const reloadResult = await getEcoNavigationRuntime().reloadCurrentPage({ clearCache: false });

		expect(reloadResult).toBe(false);
		expect(fetchSpy).toHaveBeenCalledTimes(1);

		resolveFetch(
			htmlPageResponse(
				`<html data-eco-document-owner="react-router"><body>
					<script id="__ECO_PAGE_DATA__" type="application/json">${JSON.stringify({
						schemaVersion: 2,
						moduleUrl,
						props: { label: 'done' },
					})}</script>
				</body></html>`,
				{ status: 200 },
			),
		);
		await waitUntil(() => expect(getPageState()?.props).toEqual({ label: 'done' }));
	});

	it('refreshes cached persisted layouts when HMR provides a new layout implementation', async () => {
		const FirstPage = createPageWithNamedLayout('PersistentPageA', 'Layout v1', 'shared-docs-layout');
		const UpdatedPage = createPageWithNamedLayout('PersistentPageB', 'Layout v2', 'shared-docs-layout');

		ctx.root = createRoot(ctx.container);
		ctx.root.render(
			createElement(EcoRouter, {
				page: FirstPage,
				pageProps: {},
				options: { persistLayouts: true },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);

		await expect.element(page.getByTestId('PersistentPageA-layout')).toMatchTextContent('Layout v1');

		ctx.root.render(
			createElement(EcoRouter, {
				page: UpdatedPage,
				pageProps: {},
				options: { persistLayouts: true },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
		);

		await expect.element(page.getByTestId('PersistentPageB-layout')).toMatchTextContent('Layout v2');
	});

	it('does not refresh persisted layouts on the initial bootstrap prop sync', async () => {
		let layoutMountCount = 0;
		const Layout = ({ children }: { children: ReactNode }) => {
			layoutMountCount += 1;
			return createElement('div', { 'data-testid': 'bootstrap-layout' }, children);
		};
		(Layout as typeof Layout & { config?: { identity?: { id: string } } }).config = {
			identity: { id: 'bootstrap-layout' },
		};

		const Page = (() => createElement('div', { 'data-testid': 'bootstrap-page' }, 'page')) as ReturnType<
			typeof createMockPageComponent
		> & {
			config?: { layouts: [typeof Layout] };
		};
		Page.config = { layouts: [Layout] };

		ctx.root = createRoot(ctx.container);
		const routerProps = {
			page: Page,
			pageProps: {},
			options: { persistLayouts: true },
			children: createElement(PageContent),
		};

		ctx.root.render(createElement(EcoRouter, routerProps));
		await expect.element(page.getByTestId('bootstrap-layout')).toBeInTheDocument();
		expect(layoutMountCount).toBe(1);

		await renderAndFlushEffects(() => ctx.root.render(createElement(EcoRouter, routerProps)));
		expect(layoutMountCount).toBe(1);
	});
});
