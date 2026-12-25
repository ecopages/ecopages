/**
 * ImageProcessorPlugin
 * @module @ecopages/image-processor
 */

import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import {
	mergeProcessorOptions,
	Processor,
	resolveGeneratedPath,
	type AppTypes,
	type EcoBuildPlugin,
	type ProcessorConfig,
	type ProcessorWatchChanges,
	type ProcessorWatchConfig,
} from '@ecopages/core/processor';
import { Logger } from '@ecopages/logger';
import { isEcopagesEnvEnabled } from '@ecopages/core/processor';
import { createImagePlugin } from './image-plugins.ts';
import { ImageProcessor } from './image-processor.ts';
import {
	getOutputSources,
	getSourceImagePaths,
	loadProcessedImagesFromDisk,
	type ImageMap,
} from './image-runtime-state.ts';
import type { ImageSize, ImageSpecifications } from './types.ts';
import { anyCaseToCamelCase } from './utils.ts';

const logger = new Logger('[@ecopages/image-processor]', {
	debug: isEcopagesEnvEnabled('ECOPAGES_LOGGER_DEBUG'),
});

/**
 * Configuration for the image processor
 */
export interface ImageProcessorConfig {
	sourceDir: string;
	outputDir: string;
	/**
	 * The URL path the optimized images are served at.
	 *
	 * @remarks
	 * Used as written, so a site under a Base Path includes it. A plugin created with no options serves at
	 * `/assets/optimized` under the app's `basePath`.
	 */
	publicPath: string;
	/**
	 * @default []
	 */
	sizes: ImageSize[];
	quality: number;
	format: 'webp' | 'jpeg' | 'png' | 'avif';
	/**
	 * Optional list of accepted image formats
	 * @default ["jpg", "jpeg", "png", "webp"]
	 */
	acceptedFormats?: string[];
	/**
	 * @default true
	 */
	cacheEnabled?: boolean;
}

/**
 * ImageMap
 * This is the representation of the image map in the virtual module
 */
export type { ImageMap } from './image-runtime-state.ts';

/**
 * ImageProcessorPlugin
 * A Processor for optimizing images.
 */
export class ImageProcessorPlugin extends Processor<Partial<ImageProcessorConfig>> {
	declare private processor: ImageProcessor;
	private resolvedConfig?: ImageProcessorConfig;
	public processedImages: Record<string, ImageSpecifications> = {};
	private preparation?: Promise<void>;

	constructor(config: Omit<ProcessorConfig<Partial<ImageProcessorConfig>>, 'name'>) {
		const acceptedFormats = config.options?.acceptedFormats ?? ['jpg', 'jpeg', 'png', 'webp'];
		const extensionPatterns = acceptedFormats.map((format) => `*.${format.replace(/^\./, '')}`);

		const defaultWatchConfig: ProcessorWatchConfig = {
			paths: [],
			extensions: acceptedFormats,
			onChanges: async (changes) => this.handleImageChanges(changes),
			onError: (error) => logger.error('Watcher error', { error }),
		};

		super({
			...config,
			name: 'ecopages-image-processor',
			capabilities: [
				{
					kind: 'image',
					extensions: extensionPatterns,
				},
			],
			watch: config.watch ? mergeProcessorOptions(defaultWatchConfig, config.watch) : defaultWatchConfig,
		});
	}

	/** @remarks The watcher selects by extension, so it also reports images outside `sourceDir`, such as public files. */
	private async handleImageChanges({ created, changed, deleted }: ProcessorWatchChanges): Promise<void> {
		if (!this.resolvedConfig) return;
		const sourceDir = path.resolve(this.resolvedConfig.sourceDir);
		const isSource = (imagePath: string) => path.isWithin(sourceDir, imagePath);

		const changedImages = [...created, ...changed].filter(isSource);
		if (changedImages.length > 0) {
			await this.process(changedImages);
		}

		for (const imagePath of deleted.filter(isSource)) {
			await this.deleteProcessedImagesbyPath(imagePath);
		}
	}

	override plugins(): EcoBuildPlugin[] {
		return [createImagePlugin(this.processedImages, () => this.ensurePrepared())];
	}

	/**
	 * Replaces image-map contents without swapping the backing object.
	 *
	 * @remarks
	 * The build/runtime virtual-module plugins close over `processedImages`, so
	 * mutating the existing object keeps those plugins live after preparation.
	 */
	private replaceProcessedImages(images: ImageMap): void {
		for (const key of Object.keys(this.processedImages)) {
			delete this.processedImages[key];
		}

		Object.assign(this.processedImages, images);
	}

	/**
	 * Resolves processor config and creates the sharp-backed worker instance.
	 */
	private initializeProcessor(): void {
		if (this.processor && this.resolvedConfig) {
			return;
		}

		if (!this.context) {
			throw new Error('ImageProcessor requires context to be set');
		}

		logger.debug('Setting up image processor', {
			srcDir: this.context.srcDir,
			distDir: this.context.distDir,
		});

		const defaultConfig = {
			sourceDir: `${this.context.srcDir}/public/assets/images`,
			outputDir: `${this.context.distDir}/assets/optimized`,
			publicPath: `${this.context.config.basePath}/assets/optimized`,
			sizes: [],
			quality: 80,
			format: 'webp' as const,
		};

		const config = this.options ? mergeProcessorOptions(defaultConfig, this.options) : defaultConfig;
		this.resolvedConfig = config;

		this.processor = new ImageProcessor(config, {
			readCache: (key) => this.readCache(key),
			writeCache: (key, data) => this.writeCache(key, data),
		});

		if (this.watchConfig) {
			this.watchConfig.paths = [config.sourceDir];
		}
	}

	private getRuntimeVirtualModulePath(): string {
		if (!this.context) {
			throw new Error('ImageProcessor requires context to be set');
		}

		return resolveGeneratedPath('cache', {
			root: this.context.distDir,
			module: this.name,
			subPath: 'virtual-module.ts',
		});
	}

	/**
	 * Restores in-memory image state from previously generated dist artifacts.
	 *
	 * @returns `true` when state was restored without invoking sharp.
	 */
	private async syncProcessedImagesFromDisk(): Promise<boolean> {
		const { processor } = this;
		if (!this.resolvedConfig || !processor) {
			return false;
		}

		const sourceImages = await getSourceImagePaths(this.resolvedConfig);
		const imageMap = await loadProcessedImagesFromDisk({
			resolvedConfig: this.resolvedConfig,
			runtimeVirtualModulePath: this.getRuntimeVirtualModulePath(),
			cacheKeyOf: (imagePath) => processor.encodingCacheKey(imagePath),
		});
		if (imageMap === null) {
			return false;
		}

		if (sourceImages.length > 0 && Object.keys(imageMap).length !== sourceImages.length) {
			return false;
		}

		this.replaceProcessedImages(imageMap);

		if (Object.keys(imageMap).length > 0) {
			this.writeRuntimeModule();
		}

		return true;
	}

	private async ensureGeneratedOutputs(): Promise<void> {
		if (!this.processor) {
			throw new Error('ImageProcessor not initialized');
		}

		if (await this.syncProcessedImagesFromDisk()) {
			return;
		}

		this.replaceProcessedImages(await this.processor.processDirectory());
		this.writeRuntimeModule();
	}

	private writeGeneratedFile(filePath: string, content: string): void {
		fileSystem.ensureDir(path.dirname(filePath));

		if (fileSystem.exists(filePath) && fileSystem.readFileSync(filePath) === content) {
			return;
		}

		fileSystem.write(filePath, content);
	}

	/**
	 * Ensures optimized image outputs and virtual-module state exist on disk.
	 */
	async setup(): Promise<void> {
		this.preparation = this.prepare();
		await this.preparation;
	}

	private async prepare(): Promise<void> {
		this.initializeProcessor();
		await this.ensureGeneratedOutputs();
	}

	/**
	 * Prepares the image map on first load of `ecopages:images` when `setup()` has not run in this process.
	 *
	 * @remarks
	 * The Lit static render worker skips Processor setup because the main thread already wrote the outputs, so
	 * the worker's map starts empty and is restored from those outputs here.
	 */
	private ensurePrepared(): Promise<void> {
		this.preparation ??= this.prepare();
		return this.preparation;
	}

	/**
	 * Process images.
	 * @param images
	 */
	async process(images: string[]): Promise<void> {
		if (!this.processor) {
			throw new Error('ImageProcessor not initialized');
		}

		logger.debug('Processing images', { count: images.length });

		for (const image of images) {
			try {
				const result = await this.processor.processImage(image);
				if (result) {
					const key = path.basename(image);
					const previous = this.processedImages[key];
					this.processedImages[key] = result;
					if (previous) {
						await this.removeSupersededOutputs(previous, result);
					}
				}
			} catch (error) {
				logger.error('Failed to process image', { image, error });
			}
		}

		this.writeRuntimeModule();
	}

	/**
	 * Deletes the optimized files and cache entry recorded for a removed source image.
	 *
	 * @remarks
	 * Variant files are named after a hash of their bytes, so the files to delete are
	 * the ones the recorded specification points at, not a pattern on the source name.
	 */
	async deleteProcessedImagesbyPath(imagePath: string): Promise<void> {
		if (!this.processor) {
			throw new Error('ImageProcessor not initialized');
		}

		logger.debug('Deleting processed images', { path: imagePath });

		const key = path.basename(imagePath);
		const previous = this.processedImages[key];
		if (!previous) {
			return;
		}

		delete this.processedImages[key];
		await this.removeSupersededOutputs(previous);

		this.writeRuntimeModule();
	}

	/**
	 * Removes the cache entry and the output files of `previous` that `next` no longer uses.
	 *
	 * @remarks
	 * Identical encoded bytes share one hashed file across source images, so a file
	 * is only removed once no remaining specification references it.
	 */
	private async removeSupersededOutputs(previous: ImageSpecifications, next?: ImageSpecifications): Promise<void> {
		if (!this.resolvedConfig) {
			throw new Error('ImageProcessor not initialized');
		}

		const referenced = new Set<string>();
		for (const spec of [...Object.values(this.processedImages), ...(next ? [next] : [])]) {
			for (const src of getOutputSources(spec)) {
				referenced.add(path.basename(src));
			}
		}

		const files = getOutputSources(previous)
			.map((src) => path.basename(src))
			.filter((name) => !referenced.has(name));

		for (const file of new Set(files)) {
			const filePath = path.join(this.resolvedConfig.outputDir, file);
			try {
				await fileSystem.removeAsync(filePath);
				logger.debug('Deleted processed image', { file: filePath });
			} catch (error) {
				logger.error('Failed to delete processed image', { file: filePath, error });
			}
		}

		if (previous.cacheKey !== next?.cacheKey) {
			const cachePath = this.getCachePath(previous.cacheKey);
			try {
				await fileSystem.removeAsync(cachePath);
				logger.debug('Deleted cache file for image', { cachePath });
			} catch (error) {
				logger.error('Failed to delete cache file for image', { cachePath, error });
			}
		}
	}

	/** Types each image as an export of `ecopages:images`. */
	override appTypes(): AppTypes {
		const images = Object.keys(this.processedImages).map(
			(key) => `\texport const ${anyCaseToCamelCase(key)}: ImageSpecifications;`,
		);
		return {
			references: ['@ecopages/image-processor/types'],
			declarations: [
				`declare module 'ecopages:images' {`,
				`\timport type { ImageSpecifications } from '@ecopages/image-processor/types';`,
				...images,
				`}`,
			].join('\n'),
		};
	}

	/** Writes the runtime module of `ecopages:images`. */
	private writeRuntimeModule(): void {
		if (!this.context) throw new Error('Processor is not configured correctly');

		const runtimeVirtualModulePath = resolveGeneratedPath('cache', {
			root: this.context.distDir,
			module: this.name,
			subPath: 'virtual-module.ts',
		});

		const runtimeModuleContent = Object.entries(this.processedImages)
			.map(([key, value]) => {
				return `export const ${anyCaseToCamelCase(key)} = ${JSON.stringify(value, null, 2)} as const;`;
			})
			.join('\n\n');

		this.writeGeneratedFile(runtimeVirtualModulePath, runtimeModuleContent);
		logger.debug('Generated runtime virtual module for images', { runtimeVirtualModulePath });
	}
}

export const imageProcessorPlugin = (
	config: Omit<ProcessorConfig<Partial<ImageProcessorConfig>>, 'name'>,
): ImageProcessorPlugin => {
	return new ImageProcessorPlugin(config);
};
