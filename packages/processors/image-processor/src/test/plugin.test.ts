import { afterEach, describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import sharp from 'sharp';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { GENERATED_BASE_PATHS } from '@ecopages/core/build';
import type { EcoBuildOnLoadResult, EcoBuildPluginBuilder } from '@ecopages/core/processor';
import { ImageProcessor } from '../image-processor';
import { imageProcessorPlugin } from '../plugin';

const tempRoots: string[] = [];

async function createTestImage(filePath: string, background = '#ffffff'): Promise<void> {
	await sharp({
		create: {
			width: 1200,
			height: 800,
			channels: 4,
			background,
		},
	})
		.png()
		.toFile(filePath);
}

function createImageProcessorPlugin(options: {
	sourceDir: string;
	outputDir: string;
	publicPath?: string;
	sizes?: Array<{ width: number; label: string }>;
}) {
	return imageProcessorPlugin({
		options: {
			sourceDir: options.sourceDir,
			outputDir: options.outputDir,
			publicPath: options.publicPath ?? '/images',
			quality: 80,
			format: 'webp',
			sizes: options.sizes ?? [{ width: 320, label: 'sm' }],
		},
	});
}

afterEach(() => {
	vi.restoreAllMocks();
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe('ImageProcessorPlugin', () => {
	test('routes the source images of a watch batch through one processing call and each deleted source', async () => {
		const rootDir = path.fromNative(
			fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-watch-batch-')),
		);
		tempRoots.push(rootDir);
		const sourceDir = path.join(rootDir, 'src', 'images');
		const plugin = createImageProcessorPlugin({
			sourceDir,
			outputDir: path.join(rootDir, 'dist', 'client', 'images'),
		});
		plugin.setContext(
			await finalizeEcoPagesConfig({ rootDir, baseUrl: 'http://localhost:3000', processors: [plugin] }),
		);
		await plugin.setup();
		const processSpy = vi.spyOn(plugin, 'process').mockResolvedValue();
		const deleteSpy = vi.spyOn(plugin, 'deleteProcessedImagesbyPath').mockResolvedValue();
		const watchConfig = plugin.getWatchConfig();
		if (!watchConfig?.onChanges) {
			throw new Error('Expected image processor batched watch handler');
		}

		await watchConfig.onChanges({
			created: [`${sourceDir}/created.png`, `${rootDir}/src/public/hero.png`],
			changed: [`${sourceDir}/changed.png`],
			deleted: [`${sourceDir}/deleted.png`, `${rootDir}/src/public/hero.png`],
			bridge: {} as never,
		});

		expect(processSpy).toHaveBeenCalledTimes(1);
		expect(processSpy).toHaveBeenCalledWith([`${sourceDir}/created.png`, `${sourceDir}/changed.png`]);
		expect(deleteSpy).toHaveBeenCalledTimes(1);
		expect(deleteSpy).toHaveBeenCalledWith(`${sourceDir}/deleted.png`);
	});

	test('finalization leaves images and their types alone until setup', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-prepare-')));
		tempRoots.push(rootDir);

		const sourceDir = path.join(rootDir, 'src', 'images');
		const outputDir = path.join(rootDir, 'dist', 'client', 'images');
		fs.mkdirSync(sourceDir, { recursive: true });
		await createTestImage(path.join(sourceDir, 'hero.png'));

		const plugin = createImageProcessorPlugin({ sourceDir, outputDir });

		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);

		expect(plugin.appTypes().declarations).not.toContain('heroPng');
		expect(fs.existsSync(outputDir)).toBe(false);

		await plugin.setup();

		expect(plugin.appTypes().declarations).toContain('export const heroPng: ImageSpecifications;');
		expect(fs.readdirSync(outputDir).some((file) => file.endsWith('.webp'))).toBe(true);
	});

	test.each([
		['the default', 'default', '/sub/assets/optimized'],
		['the default of options that leave it out', 'partial', '/sub/assets/optimized'],
		['an explicit value as written', 'explicit', '/images'],
	] as const)('serves images at %s publicPath under a Base Path', async (_name, kind, expected) => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-base-path-')));
		tempRoots.push(rootDir);
		const sourceDir = path.join(rootDir, 'src', 'public', 'assets', 'images');
		fs.mkdirSync(sourceDir, { recursive: true });
		await createTestImage(path.join(sourceDir, 'hero.png'));
		const plugin = {
			default: () => imageProcessorPlugin({}),
			partial: () => imageProcessorPlugin({ options: { sourceDir, quality: 80 } }),
			explicit: () =>
				createImageProcessorPlugin({ sourceDir, outputDir: path.join(rootDir, 'dist', 'client', 'images') }),
		}[kind]();
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '');
		const appConfig = await finalizeEcoPagesConfig({ rootDir, basePath: '/sub', processors: [plugin] });
		plugin.setContext(appConfig);

		await plugin.setup();

		const srcs = Object.values(plugin.processedImages).map((image) => image.attributes.src);
		expect(srcs).toHaveLength(1);
		expect(srcs[0]).toMatch(new RegExp(`^${expected}/[^/]+$`, 'u'));
	});

	test('finalization followed by setup processes images exactly once', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-once-')));
		tempRoots.push(rootDir);

		const sourceDir = path.join(rootDir, 'src', 'images');
		const outputDir = path.join(rootDir, 'dist', 'client', 'images');
		fs.mkdirSync(sourceDir, { recursive: true });
		await createTestImage(path.join(sourceDir, 'hero.png'));

		const processDirectorySpy = vi.spyOn(ImageProcessor.prototype, 'processDirectory');
		const plugin = createImageProcessorPlugin({ sourceDir, outputDir });

		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);

		expect(processDirectorySpy).not.toHaveBeenCalled();

		await plugin.setup();

		expect(processDirectorySpy).toHaveBeenCalledTimes(1);
		expect(fs.readdirSync(outputDir).some((file) => file.endsWith('.webp'))).toBe(true);
	});

	test('setup rehydrates generated files after dist cleanup removes them', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-plugin-')));
		tempRoots.push(rootDir);

		const sourceDir = path.join(rootDir, 'src', 'images');
		const outputDir = path.join(rootDir, 'dist', 'client', 'images');
		const imagePath = path.join(sourceDir, 'hero.png');
		fs.mkdirSync(sourceDir, { recursive: true });
		await createTestImage(imagePath);

		const processDirectorySpy = vi.spyOn(ImageProcessor.prototype, 'processDirectory');
		const plugin = createImageProcessorPlugin({ sourceDir, outputDir });

		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);

		expect(processDirectorySpy).not.toHaveBeenCalled();
		expect(
			fs.existsSync(outputDir) ? fs.readdirSync(outputDir).some((file) => file.endsWith('.webp')) : false,
		).toBe(false);

		await plugin.setup();

		const runtimeVirtualModulePath = path.join(
			rootDir,
			'dist',
			'client',
			GENERATED_BASE_PATHS.cache,
			'ecopages-image-processor',
			'virtual-module.ts',
		);

		expect(processDirectorySpy).toHaveBeenCalledTimes(1);
		expect(fs.readdirSync(outputDir).some((file) => file.endsWith('.webp'))).toBe(true);
		expect(fs.existsSync(runtimeVirtualModulePath)).toBe(true);

		fs.rmSync(path.join(rootDir, 'dist'), { recursive: true, force: true });

		await plugin.setup();

		expect(processDirectorySpy).toHaveBeenCalledTimes(2);
		expect(fs.readdirSync(outputDir).some((file) => file.endsWith('.webp'))).toBe(true);
		expect(fs.existsSync(runtimeVirtualModulePath)).toBe(true);
	});

	test('setup syncs processed images from disk without invoking sharp', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-sync-')));
		tempRoots.push(rootDir);

		const sourceDir = path.join(rootDir, 'src', 'images');
		const outputDir = path.join(rootDir, 'dist', 'client', 'images');
		fs.mkdirSync(sourceDir, { recursive: true });
		await createTestImage(path.join(sourceDir, 'hero.png'));

		const plugin = createImageProcessorPlugin({ sourceDir, outputDir });

		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);

		await plugin.setup();

		const processDirectorySpy = vi.spyOn(ImageProcessor.prototype, 'processDirectory');

		await plugin.setup();

		expect(processDirectorySpy).not.toHaveBeenCalled();
		expect(Object.keys(plugin.processedImages)).toContain('hero.png');
		expect(fs.readdirSync(outputDir).some((file) => file.endsWith('.webp'))).toBe(true);
	});

	test('the server module exports images prepared by another process without setup', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-worker-')));
		tempRoots.push(rootDir);

		const sourceDir = path.join(rootDir, 'src', 'images');
		const outputDir = path.join(rootDir, 'dist', 'client', 'images');
		fs.mkdirSync(sourceDir, { recursive: true });
		await createTestImage(path.join(sourceDir, 'hero.png'));

		const mainPlugin = createImageProcessorPlugin({ sourceDir, outputDir });
		mainPlugin.setContext(
			await finalizeEcoPagesConfig({ rootDir, baseUrl: 'http://localhost:3000', processors: [mainPlugin] }),
		);
		await mainPlugin.setup();

		const workerPlugin = createImageProcessorPlugin({ sourceDir, outputDir });
		workerPlugin.setContext(
			await finalizeEcoPagesConfig({ rootDir, baseUrl: 'http://localhost:3000', processors: [workerPlugin] }),
		);
		const processDirectorySpy = vi.spyOn(ImageProcessor.prototype, 'processDirectory');
		let loadModule: (() => Promise<EcoBuildOnLoadResult> | EcoBuildOnLoadResult) | undefined;
		const [imagePlugin] = workerPlugin.plugins();
		await imagePlugin?.setup({
			module: (_specifier, callback) => {
				loadModule = callback;
			},
		} as EcoBuildPluginBuilder);

		const result = await loadModule?.();

		expect(result?.contents).toContain('export const heroPng = ');
		expect(processDirectorySpy).not.toHaveBeenCalled();
	});

	test('setup processes images when virtual module exists but outputs were removed', async () => {
		const rootDir = path.fromNative(
			fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-stale-module-')),
		);
		tempRoots.push(rootDir);

		const sourceDir = path.join(rootDir, 'src', 'images');
		const outputDir = path.join(rootDir, 'dist', 'client', 'images');
		fs.mkdirSync(sourceDir, { recursive: true });
		await createTestImage(path.join(sourceDir, 'hero.png'));

		const processDirectorySpy = vi.spyOn(ImageProcessor.prototype, 'processDirectory');
		const plugin = createImageProcessorPlugin({ sourceDir, outputDir });

		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);

		await plugin.setup();
		expect(processDirectorySpy).toHaveBeenCalledTimes(1);

		for (const file of fs.readdirSync(outputDir)) {
			if (file.endsWith('.webp')) {
				fs.rmSync(path.join(outputDir, file));
			}
		}

		await plugin.setup();

		expect(processDirectorySpy).toHaveBeenCalledTimes(2);
		expect(fs.readdirSync(outputDir).some((file) => file.endsWith('.webp'))).toBe(true);
	});

	test('setup encodes an image again that was replaced while no server ran', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-replaced-')));
		tempRoots.push(rootDir);
		const sourceDir = path.join(rootDir, 'src', 'images');
		fs.mkdirSync(sourceDir, { recursive: true });
		const setupNewPlugin = async () => {
			const plugin = createImageProcessorPlugin({
				sourceDir,
				outputDir: path.join(rootDir, 'dist', 'client', 'images'),
			});
			plugin.setContext(
				await finalizeEcoPagesConfig({ rootDir, baseUrl: 'http://localhost:3000', processors: [plugin] }),
			);
			await plugin.setup();
			return plugin.processedImages['hero.png'].attributes.src;
		};

		await createTestImage(path.join(sourceDir, 'hero.png'), '#ffffff');
		const before = await setupNewPlugin();
		await createTestImage(path.join(sourceDir, 'hero.png'), '#000000');

		expect(await setupNewPlugin()).not.toBe(before);
	});

	describe('watch deletions and edits', () => {
		async function setupPlugin(rootDir: string, images: Record<string, string>) {
			const sourceDir = path.join(rootDir, 'src', 'images');
			fs.mkdirSync(sourceDir, { recursive: true });
			for (const [name, background] of Object.entries(images)) {
				await createTestImage(path.join(sourceDir, name), background);
			}

			const plugin = createImageProcessorPlugin({
				sourceDir,
				outputDir: path.join(rootDir, 'dist', 'client', 'images'),
				sizes: [
					{ width: 320, label: 'sm' },
					{ width: 640, label: 'md' },
				],
			});
			const appConfig = await finalizeEcoPagesConfig({
				rootDir,
				baseUrl: 'http://localhost:3000',
				processors: [plugin],
			});
			plugin.setContext(appConfig);
			await plugin.setup();

			const outputDir = path.join(rootDir, 'dist', 'client', 'images');
			const onChanges = plugin.getWatchConfig()?.onChanges;
			if (!onChanges) {
				throw new Error('Expected image processor batched watch handler');
			}

			return {
				plugin,
				sourceDir,
				outputDir,
				notify: (changes: { created?: string[]; changed?: string[]; deleted?: string[] }) =>
					onChanges({ created: [], changed: [], deleted: [], ...changes, bridge: {} as never }),
			};
		}

		test('deleting a source image removes its optimized files', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-delete-')));
			tempRoots.push(rootDir);
			const { plugin, sourceDir, outputDir, notify } = await setupPlugin(rootDir, {
				'hero.png': '#ff0000',
				'other.png': '#0000ff',
			});
			const heroFiles = plugin.processedImages['hero.png'].variants.map((variant) => path.basename(variant.src));
			const otherFiles = plugin.processedImages['other.png'].variants.map((variant) =>
				path.basename(variant.src),
			);
			expect(heroFiles).toHaveLength(2);

			fs.rmSync(path.join(sourceDir, 'hero.png'));
			await notify({ deleted: [path.join(sourceDir, 'hero.png')] });

			for (const file of heroFiles) {
				expect(fs.existsSync(path.join(outputDir, file))).toBe(false);
			}
			for (const file of otherFiles) {
				expect(fs.existsSync(path.join(outputDir, file))).toBe(true);
			}
			expect(plugin.processedImages['hero.png']).toBeUndefined();
		});

		test('editing a source image removes the files of its previous version', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-edit-')));
			tempRoots.push(rootDir);
			const { plugin, sourceDir, outputDir, notify } = await setupPlugin(rootDir, { 'hero.png': '#ff0000' });
			const before = plugin.processedImages['hero.png'].variants.map((variant) => path.basename(variant.src));

			await createTestImage(path.join(sourceDir, 'hero.png'), '#00ff00');
			await notify({ changed: [path.join(sourceDir, 'hero.png')] });

			const after = plugin.processedImages['hero.png'].variants.map((variant) => path.basename(variant.src));
			expect(after).not.toEqual(before);
			for (const file of before) {
				expect(fs.existsSync(path.join(outputDir, file))).toBe(false);
			}
			for (const file of after) {
				expect(fs.existsSync(path.join(outputDir, file))).toBe(true);
			}
		});

		test('keeps a shared optimized file until its last source image is gone', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-image-processor-shared-')));
			tempRoots.push(rootDir);
			const { plugin, sourceDir, outputDir, notify } = await setupPlugin(rootDir, {
				'a.png': '#ff00ff',
				'b.png': '#ff00ff',
			});
			const files = plugin.processedImages['a.png'].variants.map((variant) => path.basename(variant.src));
			expect(plugin.processedImages['b.png'].variants.map((variant) => path.basename(variant.src))).toEqual(
				files,
			);

			await notify({ deleted: [path.join(sourceDir, 'a.png')] });
			for (const file of files) {
				expect(fs.existsSync(path.join(outputDir, file))).toBe(true);
			}

			await notify({ deleted: [path.join(sourceDir, 'b.png')] });
			for (const file of files) {
				expect(fs.existsSync(path.join(outputDir, file))).toBe(false);
			}
		});
	});
});
