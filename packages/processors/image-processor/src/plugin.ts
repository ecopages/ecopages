/**
 * The image Processor.
 * @module @ecopages/image-processor
 */

import { path } from '@ecopages/file-system/path';
import { Processor, type AppTypes } from '@ecopages/core/processor';
import type { ImageSource } from './attributes.ts';
import { EncodedImageCache } from './encoded-image-cache.ts';
import type { EncodingOptions } from './image-encoder.ts';

/** The options of {@link imageProcessorPlugin}, all optional. */
export type ImageProcessorOptions = Partial<EncodingOptions>;

const DEFAULT_OPTIONS: EncodingOptions = { widths: [320, 640, 960, 1280, 1920], quality: 80, format: 'webp' };

/** The files a module may import as an image. */
const IMAGE_EXTENSIONS = ['.avif', '.gif', '.jpeg', '.jpg', '.png', '.tiff', '.webp'];

const OUTPUT_PATH = 'assets/images';

/**
 * Encodes the images the modules of an app import, at several widths, and gives each importer an {@link ImageSource}.
 *
 * @remarks
 * Only imported images are encoded, when a build loads them, so `setup()` has nothing to prepare.
 */
export class ImageProcessorPlugin extends Processor<EncodingOptions> {
	private cache?: EncodedImageCache;
	private readonly encoding: EncodingOptions;

	constructor(options: ImageProcessorOptions = {}) {
		const unknown = Object.keys(options).filter((name) => !(name in DEFAULT_OPTIONS));
		if (unknown.length > 0) {
			throw new Error(
				`[@ecopages/image-processor] Unknown option ${unknown.map((name) => JSON.stringify(name)).join(', ')}. imageProcessorPlugin() takes widths, quality and format.`,
			);
		}
		super({
			name: 'ecopages-image-processor',
			capabilities: [{ kind: 'image', extensions: IMAGE_EXTENSIONS }],
		});
		this.encoding = { ...DEFAULT_OPTIONS, ...options };
	}

	async setup(): Promise<void> {
		this.imageCache().prune();
	}

	override async loadAsset(file: string): Promise<ImageSource> {
		return this.imageCache().load(file);
	}

	/** Types an imported image, in either case of its extension, as an {@link ImageSource}. */
	override appTypes(): AppTypes {
		const type = `const image: import('@ecopages/image-processor/attributes').ImageSource;\nexport default image;`;
		const extensions = IMAGE_EXTENSIONS.flatMap((extension) => [extension, extension.toUpperCase()]);
		return { fileTypes: Object.fromEntries(extensions.map((extension) => [extension, type])) };
	}

	/** The cache, made on first use, since a build may load an image in a process that never runs `setup()`. */
	private imageCache(): EncodedImageCache {
		if (this.cache) return this.cache;
		if (!this.context?.cache) throw new Error('[@ecopages/image-processor] The Processor has no app yet.');
		const { config, rootDir, distDir, cache: cacheDir } = this.context;
		this.cache = new EncodedImageCache(
			{
				rootDir,
				cacheDir,
				outputDir: path.join(distDir, OUTPUT_PATH),
				publicUrl: `${config.basePath}/${OUTPUT_PATH}`,
			},
			this.encoding,
		);
		return this.cache;
	}
}

/**
 * Lets the modules of an app import images, as in `import plant from './plant.jpg'`.
 *
 * @example
 * ```ts
 * imageProcessorPlugin();
 * imageProcessorPlugin({ widths: [320, 640, 960, 1280, 1920], quality: 80, format: 'webp' });
 * ```
 */
export const imageProcessorPlugin = (options?: ImageProcessorOptions): ImageProcessorPlugin =>
	new ImageProcessorPlugin(options);
