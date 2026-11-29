import { describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { AssetDefinition, AssetProcessingService } from '../../../assets/asset-processing-service/index.ts';
import type { ResolvedLazyTrigger } from '../../../types/contracts.ts';
import { buildGlobalInjectorAssets, GLOBAL_INJECTOR_BOOTSTRAP_PACKAGE } from './global-injector-assets.service.ts';

describe('buildGlobalInjectorAssets', () => {
	it('emits the trigger map as data and boots the injector from one package script', async () => {
		const processDependencies = vi.fn(async (_dependencies: AssetDefinition[]) => []);
		const triggers: ResolvedLazyTrigger[] = [
			{ triggerId: 'eco-trigger', rules: [{ 'on:idle': { scripts: ['/assets/idle.js'] } }] },
		];

		await buildGlobalInjectorAssets(
			{ integrations: [] } as unknown as EcoPagesAppConfig,
			{ processDependencies } as unknown as AssetProcessingService,
			triggers,
			'kitajs',
		);

		const [dependencies] = processDependencies.mock.calls[0] ?? [];
		expect(dependencies).toEqual([
			expect.objectContaining({
				source: 'content',
				inline: true,
				attributes: { type: 'ecopages/global-injector-map' },
				content: JSON.stringify({ 'eco-trigger': { 'on:idle': { scripts: ['/assets/idle.js'] } } }),
			}),
			expect.objectContaining({
				source: 'node-module',
				importPath: GLOBAL_INJECTOR_BOOTSTRAP_PACKAGE,
				attributes: { type: 'module' },
			}),
		]);
		expect(
			dependencies?.some(
				(dependency) => dependency.source === 'content' && dependency.attributes?.type === 'module',
			),
		).toBe(false);
	});
});
