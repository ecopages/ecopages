import type { EcoPagesAppConfig } from '@ecopages/core';
import { CONTENT_PROCESSOR_NAME } from './constants.ts';
import type { ContentEntrySource } from './types.ts';

type EntrySourceReader = {
	readEntrySource(collectionName: string, slug: string): Promise<ContentEntrySource>;
};

/** The processor registered under the content processor's name, read from the app config a build passes around. */
function findContentProcessor(appConfig: EcoPagesAppConfig): unknown {
	const processors = 'processors' in appConfig ? appConfig.processors : undefined;
	return processors instanceof Map ? processors.get(CONTENT_PROCESSOR_NAME) : undefined;
}

function isEntrySourceReader(value: unknown): value is EntrySourceReader {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as Partial<EntrySourceReader>).readEntrySource === 'function'
	);
}

/**
 * Reads a collection entry's file path and source through the app's content processor, for build-time readers such
 * as a Generated File that turns MDX into Markdown. The path lets the reader parse the source as the page compiles
 * it, since path-relative plugins such as an include resolve against it.
 *
 * @remarks
 * The content processor owns where entries live and when its view of them changes, so a reader never globs the
 * content folder itself or repeats the collection config. The app config a Generated File or a Page hook receives is
 * the finalized one, which holds the registered Processors although its public type does not declare them. The
 * processor is found by name, not by class, since the module that calls this may load its own copy of this package.
 * @throws When the app has no content processor, or the collection or slug is unknown.
 */
export async function readContentEntrySource(
	appConfig: EcoPagesAppConfig,
	collectionName: string,
	slug: string,
): Promise<ContentEntrySource> {
	const processor = findContentProcessor(appConfig);
	if (!isEntrySourceReader(processor)) {
		throw new Error(
			`Cannot read the source of "${collectionName}/${slug}": the app config has no content processor. Add contentProcessorPlugin() to processors.`,
		);
	}
	return processor.readEntrySource(collectionName, slug);
}
