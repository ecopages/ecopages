import { clearPageState } from '../../integrations/react/src/hydration/browser/page-runtime.ts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createElement, useId } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { cleanupPageRoot } from '@ecopages/react/page-runtime';
import { startPageHydration, type PageHydrateRootOptions } from '@ecopages/react/page-hydration';
import { resetEcoNavigationRuntime } from '../../core/src/router/client/navigation-coordinator.ts';
import { EcoRouter, PageContent } from '../src/router.ts';
import { createNavigablePageHtml, htmlPageResponse, waitForRouterOwner } from './react-router.harness.ts';

const initialUrl = window.location.href;
const NEXT_MODULE = new URL('./fixtures/test-page-module.ts', import.meta.url).href;

beforeEach(() => {
	resetEcoNavigationRuntime();
	document.body.innerHTML = '';
});

afterEach(() => {
	cleanupPageRoot();
	resetEcoNavigationRuntime();
	clearPageState();
	vi.restoreAllMocks();
	window.history.replaceState(null, '', initialUrl);
	document.body.innerHTML = '';
});

it('uses the id prefix of a streamed Page once, not for a Page mounted after a navigation', async () => {
	const prefixes: Array<string | undefined> = [];
	const FirstPage = () => createElement('a', { href: '/next', id: useId(), 'data-testid': 'to-next' }, 'Next');
	const mount = (Page: () => ReturnType<typeof createElement>) =>
		startPageHydration({
			pageModuleUrl: '/first.js',
			Page,
			runtime: {
				hydrateRoot: (target, tree, options?: PageHydrateRootOptions) => {
					prefixes.push(options?.identifierPrefix);
					return hydrateRoot(target, tree, options);
				},
			},
			createTree: () =>
				createElement(EcoRouter, {
					page: Page,
					pageProps: {},
					options: { viewTransitions: false },
					children: createElement(PageContent),
				}),
			hasRouter: true,
			isMdx: false,
			hmr: { importPath: '/first.js' },
		});
	document.body.innerHTML =
		'<a href="/next" id="_eco-1R_0_" data-testid="to-next">Next</a><script id="__ECO_REACT_ROOT__" type="application/json">"eco-1"</script>';
	vi.spyOn(window, 'fetch').mockImplementation(async () => htmlPageResponse(createNavigablePageHtml(NEXT_MODULE)));

	mount(FirstPage);
	await waitForRouterOwner();
	await userEvent.click(document.querySelector('[data-testid="to-next"]')!);
	await vi.waitFor(() => expect(document.querySelector('[data-testid="to-next"]')).toBeNull());

	cleanupPageRoot();
	mount(FirstPage);
	await null;

	expect(prefixes).toEqual(['eco-1', undefined]);
	await vi.waitFor(() => expect(document.querySelector('[data-testid="to-next"]')).not.toBeNull());
	expect(document.querySelector('[data-testid="to-next"]')!.id).not.toContain('eco-1');
});
