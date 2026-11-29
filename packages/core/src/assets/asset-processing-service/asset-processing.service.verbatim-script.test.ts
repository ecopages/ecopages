import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTempRoot } from '../../adapters/shared/hmr/hmr-manager.test-helpers.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { AssetFactory } from './asset.factory.ts';
import { AssetProcessingService } from './asset-processing.service.ts';

afterEach(() => {
	vi.unstubAllEnvs();
});

async function createService() {
	const rootDir = fs.realpathSync(createTempRoot('ecopages-verbatim-script'));
	const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
	return { config, service: AssetProcessingService.createWithDefaultProcessors(config) };
}

describe('an inline script', () => {
	it('is written into the document as authored, with </script escaped', async () => {
		const { service } = await createService();
		const content = `if (a) { document.write('</script><SCRIPT>') }`;

		const [asset] = await service.processDependencies([AssetFactory.createInlineScript({ content })], undefined);

		expect(asset).toMatchObject({ kind: 'script', inline: true, position: 'head' });
		expect(asset?.content).toBe(`if (a) { document.write('<\\/script><SCRIPT>') }`);
		expect(asset?.filepath).toBeUndefined();
	});

	it('reaches no processor and is never recorded in the production ledger', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { config, service } = await createService();
		const processor = vi.fn();
		service.registerProcessor('script', 'file', { process: processor } as never);
		service.registerProcessor('script', 'node-module', { process: processor } as never);

		const assets = await service.processDependencies(
			[AssetFactory.createInlineScript({ content: 'run()' })],
			undefined,
		);

		expect(assets.map((asset) => asset.content)).toEqual(['run()']);
		expect(processor).not.toHaveBeenCalled();
		expect(requireAppRuntime(config).processedAssets.serialize().entries).toEqual([]);
	});

	it('is served by a sealed ledger without a record', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { config, service } = await createService();
		requireAppRuntime(config).processedAssets.seal();

		const assets = await service.processDependencies(
			[AssetFactory.createInlineScript({ content: 'run()', attributes: { id: 'theme-init' } })],
			undefined,
		);

		expect(assets).toEqual([
			expect.objectContaining({ content: 'run()', inline: true, attributes: { id: 'theme-init' } }),
		]);
	});

	it('keeps declaration order', async () => {
		const { service } = await createService();
		const first = AssetFactory.createInlineScript({ content: 'first()' });
		const second = AssetFactory.createInlineScript({ content: 'second()' });

		const assets = await service.processDependenciesInDeclarationOrder([first, second], undefined);

		expect(assets.map((asset) => asset.content)).toEqual(['first()', 'second()']);
	});
});
