import type { EcoPagesAppConfig, RegisteredProcessor } from '@ecopages/core';
import { CONTENT_PROCESSOR, CONTENT_PROCESSOR_NAME } from './constants.ts';
import type { ContentEntrySource } from './types.ts';

/** The content processor as a reader of entry sources. */
type EntrySourceReader = RegisteredProcessor & {
	readonly [CONTENT_PROCESSOR]: true;
	readEntrySource(collectionName: string, slug: string): Promise<ContentEntrySource>;
};

function isContentProcessor(processor: RegisteredProcessor | undefined): processor is EntrySourceReader {
	return processor !== undefined && (processor as Partial<EntrySourceReader>)[CONTENT_PROCESSOR] === true;
}

/**
 * Reads a collection entry's file path and source through the app's content processor, for build-time readers such
 * as a Generated File that turns MDX into Markdown. The path lets the reader parse the source as the page compiles
 * it, since path-relative plugins such as an include resolve against it.
 *
 * @remarks
 * The content processor owns where entries live and when its view of them changes, so a reader never globs the
 * content folder itself or repeats the collection config. It is found in `appConfig.processors` by name and
 * recognised by its brand, not by class, since the module that calls this may load its own copy of this package.
 * @throws When the app has no content processor, as at a production start, or the collection or slug is unknown.
 */
export async function readContentEntrySource(
	appConfig: EcoPagesAppConfig,
	collectionName: string,
	slug: string,
): Promise<ContentEntrySource> {
	const processor = appConfig.processors.get(CONTENT_PROCESSOR_NAME);
	if (!isContentProcessor(processor)) {
		throw new Error(
			`Cannot read the source of "${collectionName}/${slug}": the app config has no content processor. Add contentProcessorPlugin() to processors.`,
		);
	}
	return processor.readEntrySource(collectionName, slug);
}
