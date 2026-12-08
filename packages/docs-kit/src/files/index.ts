import { eco, type EcoPagesAppConfig, type GeneratedFile } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { PluggableList } from 'unified';
import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import { contentRemarkPlugins } from '../mdx/content-remark-plugins.ts';
import { extractEntry } from './extract-entry.ts';
import { renderLlmsTxt } from './llms-txt.ts';

/** Reads `features.llmsTxt.preambleFile`, relative to the app `srcDir`. */
async function readPreamble(appConfig: EcoPagesAppConfig, preambleFile: string): Promise<string> {
	const file = path.join(appConfig.absolutePaths.srcDir, preambleFile);
	if (!fileSystem.exists(file)) {
		throw new Error(`[@ecopages/docs-kit] features.llmsTxt.preambleFile: ${file} does not exist.`);
	}
	return fileSystem.readFile(file);
}

/**
 * `llms.txt`, for `src/pages/llms.txt.file.ts`: `export default llmsTxtFile(docs, entries)`.
 *
 * @throws When `features.llmsTxt` is off: the route file and the config disagree, so the build fails instead of
 * serving an index the site turned off.
 */
export function llmsTxtFile(docs: Docs, entries: readonly DocsEntry[]): GeneratedFile {
	const options = docs.options.features?.llmsTxt;
	if (!options) {
		throw new Error(
			'[@ecopages/docs-kit] A route file exports llmsTxtFile(), but features.llmsTxt is off in defineDocs(). Turn the feature on, or delete the route file.',
		);
	}
	return eco.file({
		content: async ({ appConfig }) =>
			renderLlmsTxt(entries, {
				options,
				sections: docs.options.sections,
				urls: docs.urls,
				origin: appConfig.baseUrl,
				preamble: options.preambleFile && (await readPreamble(appConfig, options.preambleFile)),
			}),
	});
}

/**
 * The Markdown twin of every page that has one, for `src/pages/docs/[...slug].md.file.ts`:
 * `export default markdownTwinFile(docs, entries)`.
 *
 * @remarks
 * A page has a twin when `docs.urls.markdownTwin(entry)` says so: the `markdownTwin` feature is on and the entry does
 * not set `llms: false`. With the feature off the route lists no path. `remarkPlugins` are the site's content plugins,
 * the list it gives `docsMdx()`, so the twin reads what the page shows.
 */
export function markdownTwinFile(
	docs: Docs,
	entries: readonly DocsEntry[],
	options: { remarkPlugins?: PluggableList } = {},
): GeneratedFile {
	const twins = entries.filter((entry) => docs.urls.markdownTwin(entry) !== null);
	const remarkPlugins = contentRemarkPlugins(options.remarkPlugins);
	return eco.file({
		paths: async () => twins.map((entry) => ({ params: { slug: [...entry.segments] } })),
		content: async ({ params, appConfig }) => {
			const slug = Array.isArray(params.slug) ? params.slug.join('/') : params.slug;
			const entry = twins.find((candidate) => candidate.slug === slug);
			if (!entry) throw HttpError.NotFound(`No docs page has the Markdown twin "${slug}".`);
			return (await extractEntry(docs, entry, appConfig, remarkPlugins)).markdown;
		},
	});
}
