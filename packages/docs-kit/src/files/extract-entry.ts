import type { EcoPagesAppConfig } from '@ecopages/core';
import { readContentEntrySource } from '@ecopages/content-processor';
import type { PluggableList } from 'unified';
import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import { extractDoc, type ExtractedDoc } from '../extract/extract-doc.ts';

/**
 * Extracts one entry of the site, reading its source through the app's content processor, with the site's component
 * rules and `remarkPlugins`, the content plugins the page compiles with.
 *
 * @remarks
 * Internal until a second caller, such as a search index, needs it.
 */
export async function extractEntry(
	docs: Docs,
	entry: DocsEntry,
	appConfig: EcoPagesAppConfig,
	remarkPlugins: PluggableList,
): Promise<ExtractedDoc> {
	const { filePath, source } = await readContentEntrySource(appConfig, docs.collectionName, entry.slug);
	return extractDoc({ entry, source, filePath, remarkPlugins, components: docs.options.extract?.components });
}
