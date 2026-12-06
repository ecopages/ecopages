import { describe, expect, it, vi } from 'vitest';
import type { AssetDefinition, AssetProcessingService } from '@ecopages/core/integration';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { path } from '@ecopages/file-system/path';
import { ReactRenderer } from './react-renderer.ts';

vi.mock('../bundling/bundle.ts', () => {
	throw new Error('The React renderer imported the build-only BundleService.');
});
vi.mock('../hmr/react-refresh.ts', () => {
	throw new Error('The React renderer imported the build-only React Refresh compiler.');
});

const rootDir = path.cwd();
const appConfig = await finalizeEcoPagesConfig({
	rootDir,
	defaultMetadata: { title: 'Test', description: 'Test' },
});

describe('ReactRenderer bundle profiles', () => {
	it('declares an island and a Page module by bundle profile, constructing no bundler plugin', async () => {
		const processDependencies = vi.fn(async (_dependencies: AssetDefinition[]) => []);
		const renderer = new ReactRenderer({
			appConfig,
			assetProcessingService: {
				processDependencies,
				getHmrManager: () => undefined,
			} as unknown as AssetProcessingService,
		});
		const counter = path.join(rootDir, 'src/components/counter.tsx');
		const cart = path.join(rootDir, 'src/components/cart.tsx');
		const identity = (id: string, file: string) => ({ identity: { id, file, integration: 'react' } });

		await renderer.hydrationAssetService.buildPageClientAssets({
			islands: [
				{ file: counter, config: identity('Counter', counter) },
				{ file: cart, config: identity('Cart', cart) },
			],
		});
		const page = await renderer.hydrationAssetService.createPageBrowserGraphDependencies(
			path.join(rootDir, 'src/pages/index.tsx'),
		);

		const islandModules = processDependencies.mock.calls[0]![0].filter(
			(dependency) => dependency.source === 'file',
		);
		const pageModule = page.find((dependency) => dependency.source === 'file');
		expect(islandModules.map((dependency) => dependency.kind === 'script' && dependency.bundleOptions)).toEqual([
			expect.objectContaining({
				profile: {
					integration: 'react',
					id: 'react-island',
					input: {
						entrypoint: 'src/components/counter.tsx',
						groupedEntrypoints: ['src/components/cart.tsx', 'src/components/counter.tsx'],
					},
				},
			}),
			expect.objectContaining({
				profile: {
					integration: 'react',
					id: 'react-island',
					input: {
						entrypoint: 'src/components/cart.tsx',
						groupedEntrypoints: ['src/components/cart.tsx', 'src/components/counter.tsx'],
					},
				},
			}),
		]);
		expect(pageModule).toMatchObject({
			bundleOptions: {
				profile: { integration: 'react', id: 'react-page', input: { entrypoint: 'src/pages/index.tsx' } },
			},
		});
		expect(JSON.stringify([...islandModules, pageModule])).not.toContain('"plugins"');
	});
});
