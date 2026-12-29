import { getEcoNavigationRuntime } from '@ecopages/core/client';
import { getPageState } from '../hydration/browser/page-runtime.ts';
import { describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useRouter, type RouterContextValue } from './context.ts';
import { EcoRouter, PageContent } from './router.ts';
import {
	createMockPageComponent,
	createNavigablePageHtml,
	getRequestPath,
	htmlPageResponse,
	useRouterTestEnvironment,
	waitUntil,
} from './react-router.test-helpers.ts';

describe('EcoRouter programmatic navigation', () => {
	const ctx = useRouterTestEnvironment();
	const moduleUrl = new URL('./fixtures/page-from-props.tsx', import.meta.url).toString();

	async function mountRouter(): Promise<{ router: () => RouterContextValue }> {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
			htmlPageResponse(createNavigablePageHtml(moduleUrl, { label: getRequestPath(input) }), { status: 200 }),
		);

		let current: RouterContextValue | null = null;
		const RouterProbe = () => {
			const router = useRouter();
			useEffect(() => {
				current = router;
			}, [router]);
			return null;
		};

		ctx.root = createRoot(ctx.container);
		ctx.root.render(
			createElement(EcoRouter, {
				page: createMockPageComponent('Home'),
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement('div', null, createElement(PageContent), createElement(RouterProbe)),
			}),
		);
		await ctx.ready();
		await waitUntil(() => expect(current).not.toBeNull());
		return { router: () => current as unknown as RouterContextValue };
	}

	it('pushes a history entry and updates the URL', async () => {
		const { router } = await mountRouter();
		const pushState = vi.spyOn(window.history, 'pushState');

		await router().navigate('/about?tab=team#section');

		await waitUntil(() => expect(getPageState()?.props).toEqual({ label: '/about' }));
		await waitUntil(() => expect(pushState).toHaveBeenCalledOnce());
		expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
			'/about?tab=team#section',
		);
		expect(pushState.mock.calls.map(([, , href]) => href)).toEqual([
			`${window.location.origin}/about?tab=team#section`,
		]);
	});

	it('replaces the current history entry when asked to', async () => {
		const { router } = await mountRouter();
		const pushState = vi.spyOn(window.history, 'pushState');
		const replaceState = vi.spyOn(window.history, 'replaceState');

		await router().navigate('/about', { replace: true });

		await waitUntil(() => expect(getPageState()?.props).toEqual({ label: '/about' }));
		await waitUntil(() => expect(replaceState).toHaveBeenCalled());
		expect(window.location.pathname).toBe('/about');
		expect(pushState).not.toHaveBeenCalled();
	});

	it('renders the previous page on back without adding a history entry', async () => {
		const { router } = await mountRouter();
		const pushState = vi.spyOn(window.history, 'pushState');
		await router().navigate('/about');
		await waitUntil(() => expect(window.location.pathname).toBe('/about'));
		await waitUntil(() => expect(pushState).toHaveBeenCalledOnce());

		window.history.back();

		await waitUntil(() => expect(window.location.pathname).toBe('/'));
		await waitUntil(() => expect(getPageState()?.props).toEqual({ label: '/' }));
		expect(pushState).toHaveBeenCalledOnce();
	});

	it('leaves a fragment of the shown page to the browser, also on back', async () => {
		await mountRouter();
		const nextPopState = () =>
			new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));

		await Promise.all([nextPopState(), Promise.resolve((window.location.hash = '#section'))]);
		expect(getEcoNavigationRuntime().hasPendingNavigationTransaction()).toBe(false);

		await Promise.all([nextPopState(), Promise.resolve(window.history.back())]);
		expect(window.location.hash).toBe('');
		expect(getEcoNavigationRuntime().hasPendingNavigationTransaction()).toBe(false);
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});

	it('loads the page on back from an entry that a script pushed', async () => {
		window.history.replaceState(null, '', '/products#list');
		await mountRouter();
		window.history.pushState(null, '', '/products?color=red');

		window.history.back();

		await waitUntil(() => expect(getPageState()?.props).toEqual({ label: '/products' }));
		expect(window.location.hash).toBe('#list');
	});

	it('leaves a fragment link to the browser after a script changed the URL, also when followed again', async () => {
		window.history.replaceState(null, '', '/login?error=x');
		await mountRouter();
		window.history.replaceState(null, '', '/login');
		const link = document.createElement('a');
		link.href = '#section';
		link.textContent = 'Section';
		ctx.container.append(link);

		for (const _visit of ['first', 'again']) {
			await userEvent.click(link);
			await new Promise((resolve) => requestAnimationFrame(resolve));
			expect(window.location.hash).toBe('#section');
			expect(getEcoNavigationRuntime().hasPendingNavigationTransaction()).toBe(false);
		}
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});
});
