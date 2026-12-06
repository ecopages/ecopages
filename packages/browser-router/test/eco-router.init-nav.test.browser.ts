import { DEFAULT_OPTIONS } from '../src/client/types.ts';
import routerDocs from '../../../apps/docs/src/content/docs/ecosystem/browser-router.mdx?raw';
import { describe, expect, it, vi } from 'vitest';
import { getEcoNavigationRuntime } from '@ecopages/core/client';
import { createRouter, EcoRouter } from '../src/client/eco-router';
import {
	clickWithNavigation,
	createLink,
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

	describe('Initialization', () => {
		it('reuses the active router and ignores options from later calls', async () => {
			const firstReload = vi.fn();
			const secondReload = vi.fn();
			fixtures.router = createRouter({ reloadDocument: firstReload });
			const secondRouter = createRouter({ reloadDocument: secondReload });

			expect(secondRouter).toBe(fixtures.router);
			await secondRouter.navigate('https://example.test/');
			expect(firstReload).toHaveBeenCalledWith('https://example.test/');
			expect(secondReload).not.toHaveBeenCalled();
		});

		it('creates a new active router after stopping the previous one', () => {
			const firstRouter = createRouter();
			firstRouter.stop();

			fixtures.router = createRouter();

			expect(fixtures.router).not.toBe(firstRouter);
			expect(createRouter()).toBe(fixtures.router);
		});

		it('keeps the active router off window', () => {
			const ownPropertiesBefore = Object.getOwnPropertyNames(window);

			fixtures.router = createRouter();

			const ownPropertiesAfter = Object.getOwnPropertyNames(window);
			expect(ownPropertiesBefore).not.toContain('__ecopages_browser_router__');
			expect(ownPropertiesAfter.filter((name) => !ownPropertiesBefore.includes(name))).not.toContain(
				'__ecopages_browser_router__',
			);
		});

		it('shares one router between two Layout scripts and navigates once per click', async () => {
			const { router: firstRouter } = await import('./fixtures/base-layout.script.ts');
			fixtures.router = firstRouter;
			const { router: secondRouter } = await import('./fixtures/nested-layout.script.ts');
			await nextFrame();
			const pageLoad = vi.fn();
			document.addEventListener('eco:page-load', pageLoad);
			try {
				expect(secondRouter).toBe(firstRouter);
				await clickWithNavigation(createLink({ href: '/shared-layout-navigation' }));
				await nextFrame();

				expect(window.location.pathname).toBe('/shared-layout-navigation');
				expect(fixtures.fetchSpy).toHaveBeenCalledTimes(1);
				expect(pageLoad).toHaveBeenCalledTimes(1);
			} finally {
				document.removeEventListener('eco:page-load', pageLoad);
				if (secondRouter !== firstRouter) secondRouter.stop();
			}
		});

		it('keeps one router when a Layout script runs again', async () => {
			const url = new URL('./fixtures/base-layout.script.ts', import.meta.url);
			url.searchParams.set('__eco_rerun', '1');
			const layout: typeof import('./fixtures/base-layout.script.ts') = await import(/* @vite-ignore */ url.href);
			fixtures.router = layout.router;
			await nextFrame();
			const dispatch = vi.spyOn(document, 'dispatchEvent');

			url.searchParams.set('__eco_rerun', '2');
			const rerun: typeof layout = await import(/* @vite-ignore */ url.href);
			try {
				await nextFrame();
				expect(rerun).not.toBe(layout);
				expect(rerun.router).toBe(layout.router);
				expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'eco:page-load' }));
			} finally {
				if (rerun.router !== layout.router) rerun.router.stop();
			}
		});

		it('should register and clean up browser-router navigation through the coordinator', () => {
			fixtures.router = new EcoRouter();
			fixtures.router.start();

			expect(getEcoNavigationRuntime().getOwnerState()).toEqual({
				owner: 'browser-router',
				canHandleSpaNavigation: true,
				persistAttribute: 'data-eco-persist',
			});

			fixtures.router.stop();

			expect(getEcoNavigationRuntime().getOwnerState()).toEqual({
				owner: 'none',
				canHandleSpaNavigation: false,
				persistAttribute: 'data-eco-persist',
			});
		});
	});

	describe('Programmatic Navigation', () => {
		it('should navigate and update history with pushState', async () => {
			fixtures.router = createRouter();
			const pushStateSpy = vi.spyOn(window.history, 'pushState');

			await fixtures.router.navigate('/new-page');

			expect(pushStateSpy).toHaveBeenCalledWith({}, '', expect.stringContaining('/new-page'));
			expect(document.body.innerHTML).toContain('New Content');
		});

		it('should use replaceState when replace option is true', async () => {
			fixtures.router = createRouter();
			const replaceStateSpy = vi.spyOn(window.history, 'replaceState');

			await fixtures.router.navigate('/replaced-page', { replace: true });

			expect(replaceStateSpy).toHaveBeenCalledWith({}, '', expect.stringContaining('/replaced-page'));
		});
	});

	describe('DOM Updates', () => {
		it('should update both head and body content', async () => {
			fixtures.router = createRouter();
			const fullMockHtml =
				'<html><head><title>New Title</title></head><body><div id="content">New Content</div></body></html>';
			fixtures.fetchSpy?.mockResolvedValueOnce(htmlFetchResponse(fullMockHtml));

			await fixtures.router.navigate('/full-update');

			expect(document.title).toBe('New Title');
			expect(document.body.innerHTML).toContain('New Content');
		});

		it('should allow custom html attributes to sync when configured', async () => {
			document.documentElement.setAttribute('data-theme', 'dark');
			fixtures.router = createRouter({
				documentElementAttributesToSync: ['lang', 'data-theme'],
			});
			const fullMockHtml =
				'<html lang="fr" data-theme="light"><head><title>New Title</title></head><body><div id="content">New Content</div></body></html>';
			fixtures.fetchSpy?.mockResolvedValueOnce(htmlFetchResponse(fullMockHtml));

			await fixtures.router.navigate('/custom-html-sync');

			expect(document.documentElement.getAttribute('data-theme')).toBe('light');
			expect(document.documentElement.getAttribute('lang')).toBe('fr');
		});
	});

	describe('Defaults', () => {
		/** A literal default as the docs write it, such as `'top'`, `false` or `['lang', 'dir']`, as a value. */
		const parseLiteral = (literal: string): unknown => JSON.parse(literal.trim().replaceAll("'", '"'));

		it('uses the option defaults the docs give in their table', () => {
			const rows = [...routerDocs.matchAll(/^\| `(\w+)`\s*\|[^|\n]*\|\s*`([^`]+)`\s*\|/gmu)];
			const literalRows = rows.filter(([, , literal]) => /^['[]|^(?:true|false|\d+)$/u.test(literal!));

			expect(literalRows.length).toBeGreaterThan(5);
			for (const [, name, literal] of literalRows) {
				expect(DEFAULT_OPTIONS[name as keyof typeof DEFAULT_OPTIONS], name).toEqual(parseLiteral(literal!));
			}
			expect(DEFAULT_OPTIONS.updateHistory).toBe(
				parseLiteral(/`updateHistory` \(default `(\w+)`\)/u.exec(routerDocs)![1]!),
			);
		});

		it('uses the prefetch defaults the docs give in their example', () => {
			const block = /prefetch: \{([^}]*)\}/u.exec(routerDocs)![1]!;
			const documented = Object.fromEntries(
				[...block.matchAll(/^\s*(\w+): ([^,\n]+),$/gmu)].map(([, key, literal]) => [
					key,
					parseLiteral(literal!),
				]),
			);

			expect(Object.keys(documented).sort()).toEqual(
				['delay', 'images', 'noPrefetchAttribute', 'respectDataSaver', 'strategy'].sort(),
			);
			expect(DEFAULT_OPTIONS.prefetch).toMatchObject(documented);
		});
	});
});
