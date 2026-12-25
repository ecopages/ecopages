import { path } from '@ecopages/file-system/path';
import type { BuildAssets } from '../build/contracts/build-contracts.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { JsonValue } from '../types/generated-file.ts';
import type { Processor } from './processor.ts';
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
 * @throws When two Processors load the same extension, naming both.
 */
export function resolveAppAssets(appConfig: Pick<EcoPagesAppConfig, 'processors'>): BuildAssets | undefined {
	const loaders = new Map<string, { name: string; load: (file: string) => Promise<JsonValue> }>();
	for (const processor of appConfig.processors?.values() ?? []) {
		if (!processor.loadAsset) continue;
		for (const extension of imageExtensionsOf(processor)) {
			const other = loaders.get(extension);
			if (other) {
				throw new Error(
					`Only one Processor may load ${extension} files, but "${other.name}" and "${processor.name}" both do.`,
				);
			}
			loaders.set(extension, { name: processor.name, load: processor.loadAsset.bind(processor) });
		}
	}
	if (loaders.size === 0) return undefined;
	return {
		extensions: [...loaders.keys()],
		load: async (file) => {
			const loader = loaders.get(path.extname(file).toLowerCase());
			if (!loader) throw new Error(describeUnloadedImage(file));
			return loader.load(file);
		},
	};
}

function imageExtensionsOf(processor: Processor): Set<string> {
	return new Set(
		processor
			.getAssetCapabilities()
			.filter((capability) => capability.kind === 'image')
			.flatMap((capability) => (capability.extensions ?? []).flatMap(extensionsOfPattern)),
	);
}
