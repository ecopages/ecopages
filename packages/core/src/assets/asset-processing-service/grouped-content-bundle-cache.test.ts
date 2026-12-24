import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { BuildInputDependencyIndex } from '../../build/cache/build-input-dependency-index.ts';
import { requireBuildRuntime } from '../../utils/app-runtime.ts';
import type { AppRuntime } from '../../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { AssetProcessingService } from './asset-processing.service.ts';
import type { FileScriptAsset } from './assets.types.ts';
import { createSourceKeysRuntime } from '../../__fixtures__/runtime/source-keys-runtime.ts';
import type { BuildRuntime } from '../../config/assembly/build-runtime.ts';

const createConfig = (): EcoPagesAppConfig =>
	({
		rootDir: '/test',
		absolutePaths: {
			distDir: '/test/dist/client',
			srcDir: '/test/src',
		},
		appRuntime: {
			build: { buildInputIndex: new BuildInputDependencyIndex() } as BuildRuntime,
			...createSourceKeysRuntime('/test'),
		} as AppRuntime,
	}) as unknown as EcoPagesAppConfig;

const originalEnsureDir = fileSystem.ensureDir;
const originalExists = fileSystem.exists;
const originalRealpath = fileSystem.realpath;
const originalHash = fileSystem.hash;

beforeEach(() => {
	fileSystem.ensureDir = vi.fn(() => {});
	fileSystem.exists = vi.fn(() => true);
	fileSystem.realpath = vi.fn((filePath: string) => filePath);
	fileSystem.hash = vi.fn(() => 'test-hash');
	vi.stubEnv('NODE_ENV', 'development');
});

afterEach(() => {
	fileSystem.ensureDir = originalEnsureDir;
	fileSystem.realpath = originalRealpath;
	fileSystem.exists = originalExists;
	fileSystem.hash = originalHash;
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

test('AssetProcessingService caches grouped outputs as a complete dependency set', async () => {
	const service = new AssetProcessingService(createConfig());
	let buildNumber = 0;
	const processGroupedMock = vi.fn(async (deps: { groupedBundle?: FileScriptAsset['groupedBundle'] }[]) => {
		buildNumber += 1;
		return deps.map((dep) => ({
			filepath: `/test/dist/client/assets/${dep.groupedBundle?.entryName}-build-${buildNumber}.js`,
			kind: 'script' as const,
			inline: false,
			groupedBundle: dep.groupedBundle,
		}));
	});
	service.registerProcessor('script', 'file', { process: vi.fn(), processGrouped: processGroupedMock });

	const entry = (entryName: string): FileScriptAsset => ({
		kind: 'script',
		source: 'file',
		filepath: `/test/src/${entryName}.ts`,
		groupedBundle: { id: 'browser-client', entryName },
	});
	const islandOne = entry('island-one');
	const islandTwo = entry('island-two');
	const islandThree = entry('island-three');

	await service.processDependencies([islandOne, islandTwo], undefined);
	await service.processDependencies([islandOne, islandThree], undefined);
	const pageAResults = await service.processDependencies([islandOne, islandTwo], undefined);
	const cachedPageAResults = await service.processDependencies([islandOne, islandTwo], undefined);

	expect(processGroupedMock).toHaveBeenCalledTimes(3);
	expect(pageAResults.map((asset) => asset.filepath)).toEqual([
		'/test/dist/client/assets/island-one-build-3.js',
		'/test/dist/client/assets/island-two-build-3.js',
	]);
	expect(cachedPageAResults.map((asset) => asset.filepath)).toEqual(pageAResults.map((asset) => asset.filepath));
});

test('AssetProcessingService invalidates a grouped cache when a bundled input changes', async () => {
	const appConfig = createConfig();
	const service = new AssetProcessingService(appConfig);
	let buildNumber = 0;
	const processGroupedMock = vi.fn(async (deps: { groupedBundle?: FileScriptAsset['groupedBundle'] }[]) => {
		buildNumber += 1;
		return deps.map((dep) => ({
			filepath: `/test/dist/client/assets/${dep.groupedBundle?.entryName}-build-${buildNumber}.js`,
			kind: 'script' as const,
			inline: false,
			groupedBundle: dep.groupedBundle,
			bundledSourceKeys: ['src/shared-store.ts'],
		}));
	});
	service.registerProcessor('script', 'file', { process: vi.fn(), processGrouped: processGroupedMock });

	const dependencies: FileScriptAsset[] = [
		{
			kind: 'script',
			source: 'file',
			filepath: '/test/src/first.ts',
			groupedBundle: { id: 'browser-client', entryName: 'island-one' },
		},
		{
			kind: 'script',
			source: 'file',
			filepath: '/test/src/second.ts',
			groupedBundle: { id: 'browser-client', entryName: 'island-two' },
		},
	];

	await service.processDependencies(dependencies, undefined);
	requireBuildRuntime(appConfig).buildInputIndex.recordChanges(['/test/src/shared-store.ts']);
	const results = await service.processDependencies(dependencies, undefined);

	expect(processGroupedMock).toHaveBeenCalledTimes(2);
	expect(results.map((asset) => asset.filepath)).toEqual([
		'/test/dist/client/assets/island-one-build-2.js',
		'/test/dist/client/assets/island-two-build-2.js',
	]);
});
