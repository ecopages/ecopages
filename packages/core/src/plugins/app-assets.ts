import { path } from '@ecopages/file-system/path';
import type { BuildAssets } from '../build/contracts/build-contracts.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { ProcessorAssetCapability, ProcessorAssetKind } from './processor.ts';
import { extensionsOfPattern } from './stylesheet-kinds.ts';

/** The image files a module may try to import, which a build without a Processor for them explains instead of parsing. */
export const IMAGE_EXTENSIONS: readonly string[] = ['.avif', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.tiff', '.webp'];

/** What to do about the imported image `file` when no registered Processor loads it. */
export function describeUnloadedImage(file: string): string {
	if (path.extname(file).toLowerCase() === '.svg') {
		return 'No Processor of this app loads SVG files, and the image Processor takes only photos and other bitmaps. Put the file in the public folder and write its URL, or write the SVG in the markup.';
	}
	return 'No Processor of this app loads it. For photos, install @ecopages/image-processor and add imageProcessorPlugin() to the Processors of eco.config.ts. A file in the public folder needs no import: write its URL.';
}

/**
 * The asset files the modules of `appConfig` may import: those the `image` capability of a Processor with `loadAsset`
 * matches, or `undefined` when it has no such Processor.
 *
 * @remarks
 * Loading a file that two Processors take fails and names both. Two may share an extension when their filters divide
 * its files.
 */
export function resolveAppAssets(appConfig: Pick<EcoPagesAppConfig, 'processors'>): BuildAssets | undefined {
	const loaders = [...(appConfig.processors?.values() ?? [])].filter((processor) => processor.loadAsset);
	const extensions = new Set(
		loaders.flatMap((processor) =>
			processor
				.getAssetCapabilities()
				.filter(({ kind }) => kind === 'image')
				.flatMap((capability) => extensionsOfCapability(capability)),
		),
	);
	if (extensions.size === 0) return undefined;
	const loadersOf = (file: string) => loaders.filter((processor) => processor.canProcessAsset('image', file));
	return {
		extensions: [...extensions],
		loads: (file) => loadersOf(file).length > 0,
		load: async (file) => {
			const [loader, other] = loadersOf(file);
			if (!loader?.loadAsset) throw new Error(describeUnloadedImage(file));
			if (other) {
				throw new Error(
					`Only one Processor may load a file, but "${loader.name}" and "${other.name}" both take this one. Give their image capabilities extensions or filters that do not overlap.`,
				);
			}
			return loader.loadAsset(file);
		},
	};
}

/** What a capability of each kind takes when it names no extension, or `*`. Core asks it about source files too. */
const DEFAULT_EXTENSIONS: Readonly<Record<ProcessorAssetKind, readonly string[]>> = {
	image: IMAGE_EXTENSIONS,
	script: [],
	stylesheet: ['.css'],
};

/** The dotted, lowercase extensions of the files `capability` takes. */
export function extensionsOfCapability({ kind, extensions = [] }: ProcessorAssetCapability): readonly string[] {
	const named = extensions.flatMap(extensionsOfPattern);
	const isOpen = extensions.length === 0 || extensions.some((pattern) => pattern.trim() === '*');
	return isOpen ? [...DEFAULT_EXTENSIONS[kind], ...named] : named;
}
