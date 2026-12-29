import { getPageState } from '../hydration/browser/page-runtime.ts';
import { describe, expect, it, vi } from 'vitest';
import { createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useRouter, type RouterContextValue } from './context.ts';
import { EcoRouter, PageContent } from './router.ts';
import type { ClientRouterOptions } from '@ecopages/core/client';
import {
	createMockPageComponent,
	createNavigablePageHtml,
	getRequestPath,
	htmlPageResponse,
	useRouterTestEnvironment,
	waitUntil,
} from './react-router.test-helpers.ts';

describe('pages the React router keeps', () => {
	const ctx = useRouterTestEnvironment();
	const moduleUrl = new URL('./fixtures/page-from-props.tsx', import.meta.url).toString();

	/** Mounts the router over a server that numbers its answers, and returns how to visit a page and what was asked. */
	async function mountRouter(cacheControl: string, options: ClientRouterOptions = {}) {
		const requests: string[] = [];
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const path = getRequestPath(input);
			requests.push(path);
			return htmlPageResponse(createNavigablePageHtml(moduleUrl, { label: `${path} ${requests.length}` }), {
				headers: { 'Cache-Control': cacheControl },
			});
		});

		let current: RouterContextValue | undefined;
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
				options: { viewTransitions: false, ...options },
				// oxlint-disable-next-line no-children-prop
				children: createElement('div', null, createElement(PageContent), createElement(RouterProbe)),
			}),
		);
		await ctx.ready();
		await waitUntil(() => expect(current).toBeDefined());

		const shows = (label: string) => waitUntil(() => expect(getPageState()?.props).toEqual({ label }));
		const visit = async (url: string, label: string) => {
			await current?.navigate(url);
			await shows(label);
		};
		return { requests, shows, visit };
	}

	it('shows a static page again without a request, from a link and on back', async () => {
		const { requests, shows, visit } = await mountRouter('public, max-age=0, must-revalidate');
		await visit('/a', '/a 1');
		await visit('/b', '/b 2');
		await visit('/a', '/a 1');

		window.history.back();
		await shows('/b 2');

		expect(requests).toEqual(['/a', '/b']);
	});

	it('asks the server for the page that is shown, whatever its fragment', async () => {
		const { requests, visit } = await mountRouter('public, max-age=0, must-revalidate');
		await visit('/a', '/a 1');
		await visit('/a', '/a 2');
		await visit('/a#end', '/a 3');

		expect(requests).toEqual(['/a', '/a', '/a']);
	});

	it.each([
		{ name: 'a dynamic page on every visit', mode: 'production', options: {}, last: '/a 3' },
		{
			name: 'a dynamic page once within the time of keepDynamicPages',
			mode: 'production',
			options: { keepDynamicPages: 30 },
			last: '/a 1',
		},
		{
			name: 'a dynamic page on every visit in development',
			mode: 'development',
			options: { keepDynamicPages: 30 },
			last: '/a 3',
		},
	])('requests $name', async ({ mode, options, last }) => {
		vi.stubEnv('NODE_ENV', mode);
		const { visit } = await mountRouter('no-store, must-revalidate', options);
		await visit('/a', '/a 1');
		await visit('/b', '/b 2');
		await visit('/a', last);
	});
});
