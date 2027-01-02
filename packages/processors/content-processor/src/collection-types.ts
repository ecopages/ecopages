import type { StandardSchema } from '@ecopages/core';
import type { ContentEntry } from './types.ts';

/**
 * Declares one content collection scanned at build time.
 * Collection keys become virtual module paths: `ecopages:content/<key>`.
 */
export type ContentCollectionDefinition<TFrontmatter extends Record<string, unknown> = Record<string, unknown>> = {
	/** Directory relative to the app `srcDir`, e.g. `content/docs`. */
	contentDir: string;
	/** Standard Schema validator for frontmatter (Zod, Valibot, ArkType, etc.). */
	schema: StandardSchema<unknown, TFrontmatter>;
	/**
	 * Sorts the collection manifest. Defaults to slug order.
	 *
	 * @remarks
	 * Declared as a method so a comparator typed for this collection's frontmatter, such as
	 * `(a: ContentEntry<DocsFrontmatter>, b: ContentEntry<DocsFrontmatter>) => number`, is
	 * accepted in the `collections` record, whose entries are not typed per collection. That
	 * is sound because `schema` validates every entry before it reaches the comparator.
	 */
	orderBy?(a: ContentEntry<TFrontmatter>, b: ContentEntry<TFrontmatter>): number;
	/**
	 * Frontmatter type for generated `ecopages:content/<collection>` modules.
	 * The processor wraps it with {@link ContentEntry} (`slug` and `segments` come from the library).
	 * Format: `./path/to/schema-file#ExportedTypeName`, relative to the app root, or a package specifier such as
	 * `@ecopages/docs-kit/config#DocsFrontmatter`.
	 */
	entryType?: string;
	/**
	 * File endings of the collection's entries. Defaults to the endings the app's Integrations compile.
	 *
	 * @remarks
	 * Set it for a collection that is only read as data in an app that compiles none of its endings. An entry whose
	 * ending no Integration compiles has no component, so importing the collection's `/server` or `/component`
	 * module fails.
	 */
	extensions?: string[];
	/**
	 * Frontmatter fields that name an image, such as `['image']` for `image: ./cover.jpg`. The path is relative to the
	 * content file.
	 *
	 * @remarks
	 * `schema` and `orderBy` see the path. The entries of `ecopages:content/<collection>` hold what importing the image
	 * gives, so the app needs a Processor that loads images, `imageProcessorPlugin()` of `@ecopages/image-processor`. An
	 * entry without the field has no image.
	 */
	images?: readonly string[];
	/**
	 * Public URL prefix for entries in this collection, e.g. `/docs`.
	 * Used with {@link ContentDevPrewarmConfig} to build dev prewarm paths.
	 */
	routePrefix?: string;
	/**
	 * Which entries to SSR-prewarm in dev when {@link routePrefix} is set.
	 * Rendering is performed by core; this only declares pathnames from the manifest.
	 */
	devPrewarm?: ContentDevPrewarmConfig;
};

/** Dev prewarm selection for a content collection manifest. */
export type ContentDevPrewarmConfig = 'first' | 'all' | { slugs: readonly string[] } | { limit: number };

/**
 * Collection registry keyed by collection name.
 */
export type ContentCollectionsConfig = Record<string, ContentCollectionDefinition>;

export type ContentProcessorConfig = {
	collections: ContentCollectionsConfig;
};
