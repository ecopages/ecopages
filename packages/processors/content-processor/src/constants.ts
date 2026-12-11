/** Processor registry name and generated artifact namespace. */
export const CONTENT_PROCESSOR_NAME = 'ecopages-content-processor';

/**
 * Brand on the content processor instance.
 *
 * @remarks
 * Registered with `Symbol.for`, so a reader recognises the registered processor whichever module graph loaded the
 * package for it, as core recognises a Generated File.
 */
export const CONTENT_PROCESSOR = Symbol.for('ecopages.content-processor');

export {
	CONTENT_COMPONENT_VIRTUAL_MODULE_PATTERN,
	CONTENT_SERVER_VIRTUAL_MODULE_PATTERN,
	CONTENT_VIRTUAL_MODULE_PATTERN,
	CONTENT_VIRTUAL_MODULE_PREFIX,
	parseCollectionSpecifier,
	type ParsedCollectionSpecifier,
} from '@ecopages/core/build/contracts';

/** Validates collection keys used in processor options and virtual module paths. */
export const COLLECTION_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
