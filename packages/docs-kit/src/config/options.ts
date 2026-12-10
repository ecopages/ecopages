import { path } from '@ecopages/file-system/path';
import type { StandardSchema } from '@ecopages/core';
import type { ContentEntry } from '@ecopages/content-processor/types';
import type { ComponentRules } from '../extract/component-rules.ts';

/** A collection entry as the kit reads it. */
export type DocsEntry = {
	slug: string;
	segments: readonly string[];
	title: string;
	description?: string;
	/** `false` leaves the page out of `llms.txt` and gives it no Markdown twin. */
	llms?: boolean;
	/** `false` leaves the page out of the search index, whatever `llms` says. */
	search?: boolean;
};

/** Sidebar sections in display order, keyed by the first segment of an entry's slug. */
export type DocsSections = Readonly<Record<string, { readonly title: string }>>;

export type LlmsTxtLink = { title: string; path: string };

export type LlmsTxtOptions = {
	/** The `# ` heading, usually the product name. */
	title: string;
	/** The `> ` line under the heading: what the product is, in one sentence. */
	summary?: string;
	/**
	 * A Markdown file the site owns, relative to the app `srcDir` like `collection.contentDir`, whose text goes between
	 * the summary and the page list, such as how to read the docs.
	 *
	 * @remarks
	 * `llms.txt` reads it each time it is generated, so an edit shows on the next request in development.
	 */
	preambleFile?: string;
	/** Sections listed after the docs pages, such as an agent skill index; each path is site-relative. */
	extraSections?: readonly { title: string; links: readonly LlmsTxtLink[] }[];
};

/**
 * The features a docs site turns on. Each is off when absent. `mermaid` adds its remark plugin to `docsMdx()`,
 * `markdownTwin` gives pages a twin URL and its route paths, and `llmsTxt` lets `llmsTxtFile()` render and adds
 * `/llms.txt` to the sitemap; with it off `llmsTxtFile()` throws. The one interaction: with `markdownTwin` on,
 * `llms.txt` links each page's twin instead of its HTML page.
 */
export type DocsFeatures = {
	/** Renders ```` ```mermaid ```` fences to SVG at build. */
	mermaid?: boolean;
	/**
	 * Serves each page as Markdown at `/docs/<section>/<slug>.md`. The site advertises it as the page's alternate with
	 * `urls.markdownTwin()`.
	 */
	markdownTwin?: boolean;
	/** Writes `/llms.txt`, listing the pages in sidebar order. */
	llmsTxt?: LlmsTxtOptions;
};

export type DocsCollectionOptions<TFrontmatter extends Record<string, unknown>> = {
	/** The content collection's name, `ecopages:content/<name>`. Defaults to `docs`. */
	name?: string;
	/** Directory relative to the app `srcDir`, such as `content/docs`. */
	contentDir: string;
	schema: StandardSchema<unknown, TFrontmatter>;
	orderBy?(a: ContentEntry<TFrontmatter>, b: ContentEntry<TFrontmatter>): number;
	/** Frontmatter type for the generated module, as `./path/to/file#TypeName`. */
	entryType?: string;
};

export type DefineDocsOptions<TFrontmatter extends Record<string, unknown> = Record<string, unknown>> = {
	collection: DocsCollectionOptions<TFrontmatter>;
	/**
	 * Sidebar sections in display order, keyed by the first slug segment. Each needs a `title`; a site that keeps more
	 * fields, such as an icon, defines the object in a typed variable of its own and passes it.
	 */
	sections: DocsSections;
	features?: DocsFeatures;
	extract?: {
		/** Rules for the site's own components, merged over the kit's. */
		components?: ComponentRules;
	};
};

/** The option names of `T`, listed once and checked against its type, so a new option cannot be left out. */
function keysOf<T>(keys: Record<keyof T, true>): readonly string[] {
	return Object.keys(keys);
}

type Defined<T> = Exclude<T, undefined>;

const TOP_LEVEL_KEYS = keysOf<DefineDocsOptions>({
	collection: true,
	sections: true,
	features: true,
	extract: true,
});
const COLLECTION_KEYS = keysOf<DocsCollectionOptions<Record<string, unknown>>>({
	name: true,
	contentDir: true,
	schema: true,
	orderBy: true,
	entryType: true,
});
const FEATURE_KEYS = keysOf<DocsFeatures>({ mermaid: true, markdownTwin: true, llmsTxt: true });
const LLMS_TXT_KEYS = keysOf<LlmsTxtOptions>({ title: true, summary: true, preambleFile: true, extraSections: true });
const EXTRACT_KEYS = keysOf<Defined<DefineDocsOptions['extract']>>({ components: true });

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(key: string, problem: string): never {
	throw new TypeError(`[@ecopages/docs-kit] defineDocs(): ${key} ${problem}`);
}

function checkObject(value: unknown, key: string, allowed: readonly string[]): Record<string, unknown> {
	if (!isRecord(value)) fail(key, 'must be an object.');
	for (const name of Object.keys(value)) {
		if (!allowed.includes(name)) fail(`${key}.${name}`, `is not an option. Known options: ${allowed.join(', ')}.`);
	}
	return value;
}

function checkOptional(
	value: Record<string, unknown>,
	key: string,
	name: string,
	type: 'string' | 'boolean' | 'function',
) {
	if (value[name] !== undefined && typeof value[name] !== type) fail(`${key}.${name}`, `must be a ${type}.`);
}

function checkLlmsTxt(value: unknown) {
	const llmsTxt = checkObject(value, 'features.llmsTxt', LLMS_TXT_KEYS);
	if (typeof llmsTxt.title !== 'string' || llmsTxt.title === '')
		fail('features.llmsTxt.title', 'must be a non-empty string.');
	checkOptional(llmsTxt, 'features.llmsTxt', 'summary', 'string');
	const { preambleFile } = llmsTxt;
	if (
		preambleFile !== undefined &&
		(typeof preambleFile !== 'string' || preambleFile === '' || path.isAbsolute(preambleFile))
	)
		fail('features.llmsTxt.preambleFile', 'must be a path relative to the app srcDir.');
	const extraSections = llmsTxt.extraSections;
	if (extraSections === undefined) return;
	if (!Array.isArray(extraSections)) fail('features.llmsTxt.extraSections', 'must be an array.');
	extraSections.forEach((section: unknown, index) => {
		const key = `features.llmsTxt.extraSections[${index}]`;
		const checked = checkObject(section, key, ['title', 'links']);
		if (typeof checked.title !== 'string') fail(`${key}.title`, 'must be a string.');
		const links = checked.links;
		if (!Array.isArray(links)) fail(`${key}.links`, 'must be an array.');
		links.forEach((link: unknown, linkIndex) => {
			const linkKey = `${key}.links[${linkIndex}]`;
			const checkedLink = checkObject(link, linkKey, ['title', 'path']);
			if (typeof checkedLink.title !== 'string') fail(`${linkKey}.title`, 'must be a string.');
			if (typeof checkedLink.path !== 'string' || !checkedLink.path.startsWith('/')) {
				fail(`${linkKey}.path`, 'must be a site-relative path that starts with "/".');
			}
		});
	});
}

function checkCollection(value: unknown) {
	const collection = checkObject(value, 'collection', COLLECTION_KEYS);
	checkOptional(collection, 'collection', 'name', 'string');
	if (typeof collection.contentDir !== 'string' || collection.contentDir === '') {
		fail('collection.contentDir', 'must be a non-empty string.');
	}
	if (!isRecord(collection.schema) || !('~standard' in collection.schema)) {
		fail('collection.schema', 'must be a Standard Schema, such as a Zod object.');
	}
	checkOptional(collection, 'collection', 'orderBy', 'function');
	checkOptional(collection, 'collection', 'entryType', 'string');
}

function checkSections(value: unknown) {
	if (!isRecord(value)) fail('sections', 'must be an object of { title } keyed by section.');
	for (const [section, config] of Object.entries(value)) {
		if (!isRecord(config) || typeof config.title !== 'string')
			fail(`sections.${section}.title`, 'must be a string.');
	}
}

function checkFeatures(value: unknown) {
	const features = checkObject(value, 'features', FEATURE_KEYS);
	checkOptional(features, 'features', 'mermaid', 'boolean');
	checkOptional(features, 'features', 'markdownTwin', 'boolean');
	if (features.llmsTxt !== undefined) checkLlmsTxt(features.llmsTxt);
}

function checkExtract(value: unknown) {
	const components = checkObject(value, 'extract', EXTRACT_KEYS).components;
	if (components === undefined) return;
	if (!isRecord(components)) fail('extract.components', 'must be an object of rules keyed by module specifier.');
	for (const [source, rules] of Object.entries(components)) {
		const key = `extract.components[${JSON.stringify(source)}]`;
		if (!isRecord(rules)) fail(key, 'must be an object of rules keyed by export name.');
		for (const [name, rule] of Object.entries(rules)) {
			if (typeof rule !== 'function') fail(`${key}.${name}`, 'must be a rule function.');
		}
	}
}

/**
 * Checks `defineDocs()` options when the config loads, so a typo fails the build naming the key instead of turning
 * a feature off without a word.
 *
 * @throws A `TypeError` naming the first key that is unknown or has the wrong type.
 */
export function validateDocsOptions(options: unknown): void {
	const root = checkObject(options, 'options', TOP_LEVEL_KEYS);
	checkCollection(root.collection);
	checkSections(root.sections);
	if (root.features !== undefined) checkFeatures(root.features);
	if (root.extract !== undefined) checkExtract(root.extract);
}
