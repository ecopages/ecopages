import type { ContentCollectionDefinition } from '@ecopages/content-processor';
import type { ComponentRules } from '../extract/component-rules.ts';
import {
	validateDocsOptions,
	type DefineDocsOptions,
	type DocsFeatures,
	type DocsSections,
	type DocsHeaderLink,
	type DocsSite,
	type DocsSocialLink,
} from './options.ts';
import { createDocsUrls, type DocsUrls } from './urls.ts';

/**
 * A docs site: the options it was defined with, and the values the app config and Pages read.
 *
 * @remarks
 * Loading it loads no build tooling, so Pages import the site's one docs config for `urls`, and a production start
 * stays free of the MDX parser. The build-only parts take it as an argument: `docsMdx(docs)` from
 * `@ecopages/docs-kit/mdx` for the Integration, `llmsTxtFile(docs, entries)` and `markdownTwinFile(docs, entries)`
 * from `@ecopages/docs-kit/files` for the route files.
 */
export type Docs = {
	/** The site's identity, with `nav` and `social` empty when the options leave them out. */
	readonly site: DocsSite & { readonly nav: readonly DocsHeaderLink[]; readonly social: readonly DocsSocialLink[] };
	readonly features: Readonly<DocsFeatures>;
	readonly sections: DocsSections;
	/** The site's component rules for Extraction, merged over the kit's when a page is extracted. */
	readonly components: ComponentRules;
	/** The content collection's name, `ecopages:content/<name>`. */
	readonly collectionName: string;
	/** The content collection, for `contentProcessorPlugin({ options: { collections: docs.collections } })`. */
	readonly collections: Record<string, ContentCollectionDefinition>;
	/** Sitemap URLs the features add, for `sitemap.extraUrls`. */
	readonly sitemap: { extraUrls: string[] };
	/** The one source of every docs URL, and of whether a page has a Markdown twin. */
	readonly urls: DocsUrls;
};

/**
 * Describes a docs site once, for the app config, the route files and the Pages.
 *
 * Options are checked when the config loads; see {@link validateDocsOptions}.
 */
export function defineDocs<TFrontmatter extends Record<string, unknown> = Record<string, unknown>>(
	options: DefineDocsOptions<TFrontmatter>,
): Docs {
	validateDocsOptions(options);
	const collectionName = options.collection.name ?? 'docs';
	const urls = createDocsUrls(options.features?.markdownTwin === true);
	return {
		site: { ...options.site, nav: options.site.nav ?? [], social: options.site.social ?? [] },
		features: options.features ?? {},
		sections: options.sections,
		components: options.extract?.components ?? {},
		collectionName,
		collections: {
			[collectionName]: {
				contentDir: options.collection.contentDir,
				schema: options.collection.schema,
				orderBy: options.collection.orderBy,
				entryType: options.collection.entryType,
			},
		},
		sitemap: { extraUrls: options.features?.llmsTxt ? [urls.llmsTxt()] : [] },
		urls,
	};
}
