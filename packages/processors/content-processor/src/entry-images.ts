import type { EcoBuildPlugin } from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { ContentEntry } from './types.ts';

/** The image of each image field of one entry. */
export type EntryImages = Readonly<Record<string, string>>;

export type EntrySource = { entry: ContentEntry; filePath: string };

/**
 * The absolute path of the image each of `fields` names in one entry; a field the entry lacks names none.
 *
 * @throws When a field holds anything but a path relative to the content file.
 */
export function resolveEntryImages({ entry, filePath }: EntrySource, fields: readonly string[]): EntryImages {
	const images: Record<string, string> = {};
	for (const field of fields) {
		const value: unknown = entry[field];
		if (value === undefined || value === null) continue;
		if (typeof value !== 'string' || !/^\.\.?\//u.test(value)) {
			throw new Error(
				`${filePath}: "${field}" is ${JSON.stringify(value)}, but it must be the path of an image relative to this file, such as ./cover.jpg.`,
			);
		}
		images[field] = path.resolve(path.dirname(filePath), value);
	}
	return images;
}

/** The specifier a module in `directory` imports `file` by. */
export function toImportSpecifier(directory: string, file: string): string {
	const relative = path.relative(directory, file);
	return relative.startsWith('.') || path.isAbsolute(relative) ? relative : `./${relative}`;
}

/**
 * Names the content file, not the generated module, when an image it names does not exist.
 *
 * @param contentFilesByImage - By collection, a content file that names each image, by the image's path.
 */
export function createEntryImagePlugin(
	contentFilesByImage: ReadonlyMap<string, ReadonlyMap<string, string>>,
): EcoBuildPlugin {
	return {
		name: 'ecopages:content-images',
		setup(build) {
			build.onResolve({ filter: /^\.\.?\/.*\.\w+$/u }, ({ path: specifier, importer }) => {
				if (!importer) return undefined;
				const image = path.resolve(path.dirname(importer), specifier);
				for (const contentFiles of contentFilesByImage.values()) {
					const contentFile = contentFiles.get(image);
					if (contentFile && !fileSystem.exists(image)) {
						throw new Error(`${contentFile} names the image ${image}, which does not exist.`);
					}
				}
				return undefined;
			});
		},
	};
}
