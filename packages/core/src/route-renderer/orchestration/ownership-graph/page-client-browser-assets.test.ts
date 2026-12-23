import { describe, expect, it, vi } from 'vitest';
import type { EcoComponent } from '../../../types/contracts.ts';
import type { ProcessedAsset } from '../../../assets/asset-processing-service/index.ts';
import { buildPageClientBrowserAssets } from './page-client-browser-assets.ts';
import type { PageClientPlan } from './page-client-plan.ts';

const asset = (name: string, attributes?: Record<string, string>): ProcessedAsset =>
	({ kind: 'script', filepath: `/dist/${name}.js`, inline: false, attributes }) as ProcessedAsset;

function createPlan(overrides: Partial<PageClientPlan> = {}): PageClientPlan {
	const react = { config: {} } as EcoComponent;
	return {
		currentIntegrationName: 'kitajs',
		integrationNames: new Set(['kitajs', 'react']),
		lazyTriggers: [],
		lazyClientEntries: [],
		lazyConfigs: [],
		islandEntries: [{ component: react, file: '/app/counter.tsx', integrationName: 'react' }],
		sourceComponents: [react],
		...overrides,
	};
}

type BuildInput = Parameters<typeof buildPageClientBrowserAssets>[0];

/** Builds `plan` for a Kita Page, with the assets each hydrating Integration in `builders` returns. */
function buildWith(
	plan: PageClientPlan,
	builders: Record<string, (plan: PageClientPlan) => ProcessedAsset[]>,
	overrides: Partial<BuildInput> = {},
) {
	return buildPageClientBrowserAssets({
		plan,
		integrationName: 'kitajs',
		resolveIslandAssetsBuilder: async (name) => {
			const build = builders[name];
			return build && (async (built) => ({ processedAssets: build(built) }));
		},
		processLazyEntries: async () => [],
		applyPendingLazyTriggers: () => [],
		...overrides,
	});
}

const filesOf = ({ processedAssets }: { processedAssets: ProcessedAsset[] }) =>
	processedAssets.map(({ filepath }) => filepath);

describe('buildPageClientBrowserAssets', () => {
	it('collects the islands of another hydrating Integration', async () => {
		const result = await buildWith(createPlan(), { react: () => [asset('counter')] });

		expect(filesOf(result)).toEqual(['/dist/counter.js']);
	});

	it('collects the islands of another Integration beside the assets of a Page owner that hydrates', async () => {
		const result = await buildWith(createPlan(), {
			kitajs: () => [asset('own')],
			react: () => [asset('counter')],
		});

		expect(filesOf(result)).toEqual(['/dist/own.js', '/dist/counter.js']);
	});

	it('builds the Page owner once when the plan lists islands of its own', async () => {
		const plan = createPlan({
			islandEntries: [
				{ component: {} as EcoComponent, file: '/app/a.kita.tsx', integrationName: 'kitajs' },
				{ component: {} as EcoComponent, file: '/app/b.tsx', integrationName: 'react' },
			],
		});

		expect(filesOf(await buildWith(plan, { kitajs: () => [asset('own')] }))).toEqual(['/dist/own.js']);
	});

	describe('lazy entries', () => {
		const plan = createPlan({ lazyClientEntries: [{ kind: 'script', source: 'content', content: '1' }] as never });
		const buildLazy = ({ lazyClientEntries }: PageClientPlan) =>
			lazyClientEntries.map(() => asset('lazy', { 'data-eco-lazy-key': 'k' }));

		it('are processed here when no Integration builds them', async () => {
			const processLazyEntries = vi.fn(async () => [asset('lazy')]);

			const result = await buildWith(plan, { react: () => [asset('island')] }, { processLazyEntries });

			expect(filesOf(result)).toEqual(['/dist/island.js', '/dist/lazy.js']);
		});

		it('are built once when several Integrations can include them', async () => {
			const processLazyEntries = vi.fn(async () => [asset('lazy')]);

			const result = await buildWith(plan, { kitajs: buildLazy, react: buildLazy }, { processLazyEntries });

			expect(filesOf(result)).toEqual(['/dist/lazy.js']);
			expect(processLazyEntries).not.toHaveBeenCalled();
		});

		it('resolve their triggers once, from the assets of every Integration', async () => {
			const config = {};
			const triggers = [{ triggerId: 'lazy', rules: [] }];
			const applyPendingLazyTriggers = vi.fn(() => triggers);

			const result = await buildWith(
				{ ...plan, lazyConfigs: [config] },
				{ kitajs: buildLazy, react: () => [asset('island')] },
				{ applyPendingLazyTriggers },
			);

			expect(result.lazyTriggers).toBe(triggers);
			expect(applyPendingLazyTriggers.mock.calls).toEqual([[result.processedAssets, [config]]]);
			expect(filesOf(result)).toEqual(['/dist/lazy.js', '/dist/island.js']);
		});
	});
});
