import type { EcoPagesAppConfig } from '@ecopages/core';
import { readContentEntrySource } from '@ecopages/content-processor';
import { remarkBasePathLinks } from '@ecopages/mdx/core/base-path-links';
import type { PluggableList } from 'unified';
import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import { extractDoc, type ExtractedDoc } from '../extract/extract-doc.ts';

/**
 * Extracts one entry of the site, reading its source through the app's content processor, with the site's component
 * rules and `remarkPlugins`, the content plugins the page compiles with, then the MDX loader's own link rewrite
 * (`basePath` and page format), so a Markdown twin links where its page does.
 *
 * @param collectionName - The collection the entry is in: the docs collection unless the search index reads another.
 */
export async function extractEntry(
	docs: Docs,
	entry: DocsEntry,
	appConfig: EcoPagesAppConfig,
	remarkPlugins: PluggableList,
	collectionName: string = docs.collectionName,
): Promise<ExtractedDoc> {
	const { filePath, source } = await readContentEntrySource(appConfig, collectionName, entry.slug);
	return extractDoc({
		entry,
		source,
		filePath,
		remarkPlugins: [
			...remarkPlugins,
			[remarkBasePathLinks, { basePath: appConfig.basePath, pageFormat: appConfig.build.pageFormat }],
		],
		components: docs.components,
	});
}
