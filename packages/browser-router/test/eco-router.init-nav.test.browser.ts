import { DEFAULT_OPTIONS } from '../src/client/types.ts';
import routerDocs from '../../../apps/docs/src/content/docs/ecosystem/browser-router.mdx?raw';
import { describe, expect, it, vi } from 'vitest';
import { getEcoNavigationRuntime } from '@ecopages/core/client';
import { createRouter, EcoRouter } from '../src/client/eco-router';
import { htmlFetchResponse, installEcoRouterTestHooks, type EcoRouterTestFixtures } from './eco-router.harness';

describe('EcoRouter', () => {
	const fixtures: EcoRouterTestFixtures = {
		router: null,
		fetchSpy: null,
	};

	installEcoRouterTestHooks(fixtures);

	describe('Initialization', () => {
		it('should reuse the active router instance across repeated createRouter calls', () => {
			const firstRouter = createRouter();
			const secondRouter = createRouter();

			fixtures.router = firstRouter;
			expect(secondRouter).toBe(firstRouter);
		});

		it('should register and clean up browser-router navigation through the coordinator', () => {
			fixtures.router = new EcoRouter();
			fixtures.router.start();

			expect(getEcoNavigationRuntime(window).getOwnerState()).toEqual({
				owner: 'browser-router',
				canHandleSpaNavigation: true,
				persistAttribute: 'data-eco-persist',
			});

			fixtures.router.stop();

			expect(getEcoNavigationRuntime(window).getOwnerState()).toEqual({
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
