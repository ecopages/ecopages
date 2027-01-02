import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { createPartialAppConfig } from '../../__fixtures__/runtime/source-keys-runtime.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { AssetFactory } from './asset.factory.ts';
import { LedgerAssetResolver } from './asset-resolver.ts';
import type { AssetDefinition, ProcessedAsset } from './assets.types.ts';

beforeEach(() => {
	vi.spyOn(fileSystem, 'realpath').mockImplementation((filePath) => filePath);
});

afterEach(() => {
	vi.restoreAllMocks();
});

/** A sealed start's config: no build runtime, and a ledger that records `records` and is sealed. */
function createSealedConfig(records: Array<[AssetDefinition, ProcessedAsset]> = []) {
	const config = createPartialAppConfig('/app', { absolutePaths: { distDir: '/app/dist/client' } });
	const ledger = requireAppRuntime(config).processedAssets;
	for (const [dependency, asset] of records) ledger.record(dependency, asset);
	ledger.seal();
	return config;
}

const script: AssetDefinition = { kind: 'script', source: 'file', filepath: '/app/src/go.ts' };
const stylesheet: AssetDefinition = { kind: 'stylesheet', source: 'file', filepath: '/app/src/page.css' };

describe('LedgerAssetResolver', () => {
	it('resolves each recorded dependency to its output in dist, writing nothing', async () => {
		vi.spyOn(fileSystem, 'exists').mockReturnValue(true);
		const write = vi.spyOn(fileSystem, 'write');
		const resolver = new LedgerAssetResolver(
			createSealedConfig([
				[script, { kind: 'script', filepath: '/app/dist/client/assets/go.js', inline: false }],
				[stylesheet, { kind: 'stylesheet', filepath: '/app/dist/client/assets/page.css' }],
			]),
		);

		const assets = await resolver.processDependencies([script, stylesheet], undefined);

		expect(assets.map((asset) => asset.srcUrl)).toEqual(['/assets/go.js', '/assets/page.css']);
		expect(write).not.toHaveBeenCalled();
	});

	it('fails a dependency the build did not record, naming it and asking for a new build', async () => {
		const resolver = new LedgerAssetResolver(createSealedConfig());

		await expect(
			resolver.processDependencies([{ kind: 'script', source: 'file', filepath: '/app/src/late.ts' }], undefined),
		).rejects.toThrow(
			'The production build did not record the script src/late.ts. Run `ecopages build` again. If it is the browser module of a Component, import that Component from app.ts, an Endpoint or a Page.',
		);
		await expect(resolver.processDependencies([stylesheet], undefined)).rejects.toThrow(
			/did not record the stylesheet src\/page\.css\. Run `ecopages build` again\.$/,
		);
	});

	it('fails a recorded output that is gone from dist', async () => {
		vi.spyOn(fileSystem, 'exists').mockReturnValue(false);
		const resolver = new LedgerAssetResolver(
			createSealedConfig([
				[script, { kind: 'script', filepath: '/app/dist/client/assets/go.js', inline: false }],
			]),
		);

		await expect(resolver.processDependencies([script], undefined)).rejects.toThrow(
			'The production build recorded dist/client/assets/go.js but it is missing. Run `ecopages build` again.',
		);
	});

	it('writes an inline script from its declaration, in declaration order, with no record', async () => {
		const resolver = new LedgerAssetResolver(createSealedConfig());
		const first = AssetFactory.createInlineScript({ content: 'first()', attributes: { id: 'theme-init' } });
		const second = AssetFactory.createInlineScript({ content: 'second()' });

		const assets = await resolver.processDependenciesInDeclarationOrder([first, second], undefined);

		expect(assets).toEqual([
			expect.objectContaining({ content: 'first()', inline: true, attributes: { id: 'theme-init' } }),
			expect.objectContaining({ content: 'second()', inline: true }),
		]);
	});
});
