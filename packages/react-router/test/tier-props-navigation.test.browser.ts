import { getPageState, setPageState } from '@ecopages/react/page-runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useRouter, type RouterContextValue } from '../src/context.ts';
import { extractTierProps } from '../src/navigation.ts';
import { EcoRouter, PageContent } from '../src/router.ts';
import {
	createMockPageComponent,
	createNavigablePageHtml,
	getRequestPath,
	htmlPageResponse,
	useRouterTestEnvironment,
	waitUntil,
} from './react-router.harness.ts';

type PageWithLayoutModule = typeof import('./fixtures/page-with-layout.tsx');

describe('EcoRouter navigation with server-resolved tier props', () => {
	const ctx = useRouterTestEnvironment();
	const moduleUrl = new URL('./fixtures/page-with-layout.tsx', import.meta.url).toString();

	let fixture: PageWithLayoutModule;

	beforeEach(async () => {
		fixture = (await import(/* @vite-ignore */ moduleUrl)) as PageWithLayoutModule;
		fixture.resetLayoutFactoryCalls();
	});

	async function mountRouter(documents: Record<string, string>): Promise<() => RouterContextValue> {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
			htmlPageResponse(documents[getRequestPath(input)] ?? '', { status: 200 }),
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
		return () => current as unknown as RouterContextValue;
	}

	it('renders the layout of a navigated page from the fetched tiers and publishes them', async () => {
		const router = await mountRouter({
			'/with-tiers': createNavigablePageHtml(moduleUrl, {}, [{ user: 'Ada' }]),
		});

		await router().navigate('/with-tiers');

		await expect.element(page.getByTestId('user')).toMatchTextContent('Ada');
		expect(getPageState()?.tiers).toEqual([{ user: 'Ada' }]);
		expect(fixture.layoutFactoryCalls()).toBe(0);
	});

	it('falls back to the layout factory when the navigated document carries no tiers', async () => {
		const router = await mountRouter({
			'/with-tiers': createNavigablePageHtml(moduleUrl, {}, [{ user: 'Ada' }]),
			'/without-tiers': createNavigablePageHtml(moduleUrl, {}),
		});
		await router().navigate('/with-tiers');
		await expect.element(page.getByTestId('user')).toMatchTextContent('Ada');

		await router().navigate('/without-tiers');

		await expect.element(page.getByTestId('user')).toMatchTextContent('factory');
		expect(getPageState()?.tiers).toBeUndefined();
		expect(fixture.layoutFactoryCalls()).toBeGreaterThan(0);
	});

	describe('extractTierProps', () => {
		it('reads the tiers of a fetched document and of the live page state', () => {
			const doc = new DOMParser().parseFromString(
				createNavigablePageHtml('/p.js', {}, [{ user: 'Ada' }]),
				'text/html',
			);
			expect(extractTierProps(doc)).toEqual([{ user: 'Ada' }]);

			setPageState({ module: '/p.js', props: {}, tiers: [{ user: 'Live' }] });
			expect(extractTierProps(document)).toEqual([{ user: 'Live' }]);
		});

		it('returns undefined when the document carries none or invalid ones', () => {
			const none = new DOMParser().parseFromString(createNavigablePageHtml('/p.js', {}), 'text/html');
			expect(extractTierProps(none)).toBeUndefined();
			const invalid = new DOMParser().parseFromString(
				createNavigablePageHtml('/p.js', {}, 'nope' as unknown as Record<string, unknown>[]),
				'text/html',
			);
			expect(extractTierProps(invalid)).toBeUndefined();
		});
	});
});
