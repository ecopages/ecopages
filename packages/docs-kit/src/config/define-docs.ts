import { eco, type EcoPagesAppConfig, type GeneratedFile } from '@ecopages/core';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { readContentEntrySource } from '@ecopages/content-processor';
import { withContentMdxPlugins } from '@ecopages/content-processor/mdx';
import type { ContentCollectionDefinition } from '@ecopages/content-processor';
import remarkGfm from 'remark-gfm';
import type { PluggableList } from 'unified';
import { extractDoc, type ExtractedDoc } from '../extract/extract-doc.ts';
import { rehypeHeadingIds } from '../mdx/rehype-heading-ids.ts';
import { rehypePierreCode } from '../mdx/rehype-pierre-code.ts';
import { remarkMermaid } from '../mdx/remark-mermaid.ts';
import { renderLlmsTxt, type DocsEntry, type LlmsTxtOptions } from './llms-txt.ts';
import { validateDocsOptions, type DefineDocsOptions, type DocsFeatures } from './options.ts';
import { createDocsUrls, type DocsUrls } from '../urls/index.ts';

type None = Record<never, never>;

/** Reads `features.llmsTxt.preambleFile`, relative to the app `srcDir`. */
async function readPreamble(appConfig: EcoPagesAppConfig, preambleFile: string): Promise<string> {
	const file = path.join(appConfig.absolutePaths.srcDir, preambleFile);
	if (!fileSystem.exists(file)) {
		throw new Error(`[@ecopages/docs-kit] features.llmsTxt.preambleFile: ${file} does not exist.`);
	}
	return fileSystem.readFile(file);
}

/** The Generated File factories of the features a site turned on, and only those. */
export type DocsFiles<TFeatures extends DocsFeatures> = (TFeatures extends { markdownTwin: true }
	? {
			/**
			 * The Markdown twin of every page that does not set `llms: false`, for
			 * `src/pages/docs/[...slug].md.file.ts`.
			 */
			markdownTwin(entries: readonly DocsEntry[]): GeneratedFile;
		}
	: None) &
	(TFeatures extends { llmsTxt: LlmsTxtOptions }
		? {
				/** `llms.txt`, for `src/pages/llms.txt.file.ts`. */
				llmsTxt(entries: readonly DocsEntry[]): GeneratedFile;
			}
		: None);

/** The MDX options a site passes to its Integration, `ecopagesJsxPlugin({ mdx: docs.mdx })`. */
export type DocsMdxOptions = {
	remarkPlugins: PluggableList;
	rehypePlugins: PluggableList;
};

export type Docs<TFeatures extends DocsFeatures> = {
	mdx: DocsMdxOptions;
	/** The content collection, for `contentProcessorPlugin({ options: { collections: docs.collections } })`. */
	collections: Record<string, ContentCollectionDefinition>;
	/** Sitemap URLs the features add, for `sitemap.extraUrls`. */
	sitemap: { extraUrls: string[] };
	urls: DocsUrls;
	files: DocsFiles<TFeatures>;
	/** Extracts one entry with the site's content plugins and component rules. */
	extract(entry: DocsEntry, appConfig: EcoPagesAppConfig): Promise<ExtractedDoc>;
};

/**
 * Returns the config fragments a docs site spreads into `eco.config.ts`, and the factories its route files call.
 *
 * @remarks
 * Plugin order is fixed and explicit. Remark: frontmatter, GFM, the site's `mdx.remarkPlugins`, then presentation
 * plugins (Mermaid, then the site's `mdx.presentationRemarkPlugins`). Rehype: heading ids, Pierre code, then the
 * site's `mdx.rehypePlugins`. Extraction runs only the content remark plugins, not the presentation ones, so it reads
 * what the page says, and heading ids run first, so every later plugin and the extraction see the same ids.
 *
 * Options are checked when the config loads; see {@link validateDocsOptions}.
 */
export function defineDocs<
	const TFeatures extends DocsFeatures = None,
	TFrontmatter extends Record<string, unknown> = Record<string, unknown>,
>(options: DefineDocsOptions<TFeatures, TFrontmatter>): Docs<TFeatures> {
	validateDocsOptions(options);

	const features = (options.features ?? {}) as TFeatures;
	const collectionName = options.collection.name ?? 'docs';
	const urls = createDocsUrls(options);
	const components = options.extract?.components;

	const contentRemarkPlugins: PluggableList = withContentMdxPlugins({
		remarkPlugins: [remarkGfm, ...(options.mdx?.remarkPlugins ?? [])],
	}).remarkPlugins;
	const presentationRemarkPlugins: PluggableList = [
		...(features.mermaid ? [remarkMermaid] : []),
		...(options.mdx?.presentationRemarkPlugins ?? []),
	];

	const extract: Docs<TFeatures>['extract'] = async (entry, appConfig) => {
		const { filePath, source } = await readContentEntrySource(appConfig, collectionName, entry.slug);
		return extractDoc({ entry, source, filePath, remarkPlugins: contentRemarkPlugins, components });
	};

	const files: Partial<Record<'markdownTwin' | 'llmsTxt', (entries: readonly DocsEntry[]) => GeneratedFile>> = {};
	if (features.markdownTwin) {
		files.markdownTwin = (entries) =>
			eco.file({
				paths: async () =>
					entries
						.filter((entry) => urls.markdownTwin(entry) !== null)
						.map((entry) => ({ params: { slug: [...entry.segments] } })),
				content: async ({ params, appConfig }) => {
					const slug = Array.isArray(params.slug) ? params.slug.join('/') : params.slug;
					const entry = entries.find((candidate) => candidate.slug === slug);
					if (!entry) throw new Error(`No docs entry for the Markdown twin "${slug}".`);
					return (await extract(entry, appConfig)).markdown;
				},
			});
	}
	const llmsTxt = features.llmsTxt;
	if (llmsTxt) {
		files.llmsTxt = (entries) =>
			eco.file({
				content: async ({ appConfig }) =>
					renderLlmsTxt(entries, {
						options: llmsTxt,
						sections: options.sections,
						urls,
						origin: appConfig.baseUrl,
						preamble: llmsTxt.preambleFile && (await readPreamble(appConfig, llmsTxt.preambleFile)),
					}),
			});
	}

	return {
		mdx: {
			remarkPlugins: [...contentRemarkPlugins, ...presentationRemarkPlugins],
			rehypePlugins: [rehypeHeadingIds, rehypePierreCode, ...(options.mdx?.rehypePlugins ?? [])],
		},
		collections: {
			[collectionName]: {
				contentDir: options.collection.contentDir,
				schema: options.collection.schema,
				orderBy: options.collection.orderBy,
				entryType: options.collection.entryType,
			},
		},
		sitemap: { extraUrls: llmsTxt ? [urls.llmsTxt()] : [] },
		urls,
		files: files as DocsFiles<TFeatures>,
		extract,
	};
}
