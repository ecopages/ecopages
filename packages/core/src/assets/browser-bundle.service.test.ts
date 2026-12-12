import { describe, expect, it, vi } from 'vitest';
import { BuildQueue, requireBuildQueue } from '../build/runtime/build-queue.ts';
import { createAppBuildManifest } from '../build/contracts/build-manifest.ts';
import { isHashedBrowserAsset } from './hashed-browser-asset.ts';
import { BrowserBundleService } from './browser-bundle.service.ts';
import { createBuildSuccess } from '../__fixtures__/build/build-result.ts';

describe('BrowserBundleService', () => {
	it('queues browser-script builds on the build lane', async () => {
		const build = vi.fn(async () =>
			createBuildSuccess({ outputs: [{ path: '/tmp/out/entry.js', contentHashed: true }] }),
		);
		const appConfig = createAppConfig(build);
		const queue = requireBuildQueue(appConfig);
		const queueBuild = vi.spyOn(queue, 'build');

		await new BrowserBundleService(appConfig).bundle({
			lane: 'build',
			entrypoints: ['/tmp/entry.ts'],
			outdir: '/tmp/out',
			minify: false,
			naming: '[name].js',
		});

		expect(queueBuild).toHaveBeenCalledWith(expect.objectContaining({ entrypoints: ['/tmp/entry.ts'] }), 'build');
		expect(build).toHaveBeenCalledTimes(1);
		expect(isHashedBrowserAsset('/tmp/out/entry.js')).toBe(true);
	});

	it('queues HMR rebuilds on the hmr lane', async () => {
		const build = vi.fn(async () => createBuildSuccess({ outputs: [{ path: '/tmp/out/entry.js' }] }));
		const appConfig = createAppConfig(build);
		const queue = requireBuildQueue(appConfig);
		const queueBuild = vi.spyOn(queue, 'build');

		await new BrowserBundleService(appConfig).bundle({
			lane: 'hmr',
			entrypoints: ['/tmp/layout.tsx'],
			outdir: '/tmp/out',
			minify: false,
			naming: '[name].js',
		});

		expect(queueBuild).toHaveBeenCalledWith(expect.objectContaining({ entrypoints: ['/tmp/layout.tsx'] }), 'hmr');
		expect(build).toHaveBeenCalledWith(
			expect.objectContaining({ entrypoints: ['/tmp/layout.tsx'], target: 'browser', format: 'esm' }),
		);
	});

	it('adds the component identity transform to browser bundle builds', async () => {
		const build = vi.fn(async () => createBuildSuccess({ outputs: [{ path: '/tmp/out/entry.js' }] }));
		const appConfig = {
			loaders: new Map(),
			build: { pageFormat: 'directory' },
			integrations: [{ name: 'react', extensions: ['.tsx'] }],
		} as any;

		setAppBuildAdapterForTest(appConfig, {
			build,
			resolve: () => '',
		});

		const service = new BrowserBundleService(appConfig);
		await service.bundle({
			lane: 'hmr',
			entrypoints: ['/tmp/layout.tsx'],
			outdir: '/tmp/out',
			minify: false,
			naming: '[name].js',
		});

		expect(build).toHaveBeenCalledWith(
			expect.objectContaining({
				plugins: expect.arrayContaining([
					expect.objectContaining({ name: 'eco-component-identity-attribution' }),
				]),
			}),
		);
	});

	it('passes grouped entry names to the build executor as named entrypoints', async () => {
		const build = vi.fn(async () => createBuildSuccess({ outputs: [{ path: '/tmp/out/page-entry.js' }] }));
		const appConfig = {
			loaders: new Map(),
			build: { pageFormat: 'directory' },
			integrations: [],
		} as any;

		setAppBuildAdapterForTest(appConfig, {
			build,
			resolve: () => '',
		});

		const service = new BrowserBundleService(appConfig);
		await service.bundleGroupedEntries(
			[
				{ entryName: 'page-entry', entrypoint: '/tmp/.eco/content-script-entries/abc123.js' },
				{ entryName: 'module-images', entrypoint: '/tmp/.eco/content-script-entries/def456.js' },
			],
			{
				lane: 'build',
				outdir: '/tmp/out',
				minify: false,
				naming: '[name]-[hash].[ext]',
			},
		);

		expect(build).toHaveBeenCalledWith(
			expect.objectContaining({
				entrypoints: {
					'page-entry': '/tmp/.eco/content-script-entries/abc123.js',
					'module-images': '/tmp/.eco/content-script-entries/def456.js',
				},
			}),
		);
	});
});

function setAppBuildAdapterForTest(appConfig: any, adapter: any): void {
	appConfig.appRuntime = {
		...(appConfig.appRuntime ?? {}),
		build: {
			...(appConfig.appRuntime?.build ?? {}),
			buildAdapter: adapter,
			buildQueue: new BuildQueue(adapter),
			buildManifest: appConfig.appRuntime?.build?.buildManifest ?? createAppBuildManifest([]),
		},
	};
}

function createAppConfig(build: ReturnType<typeof vi.fn>): any {
	const appConfig = { loaders: new Map(), integrations: [], build: { pageFormat: 'directory' } } as any;
	setAppBuildAdapterForTest(appConfig, {
		build,
		resolve: () => '',
	});
	return appConfig;
}
