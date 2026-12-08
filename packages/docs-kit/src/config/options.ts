import type { StandardSchema } from '@ecopages/core';
import type { ContentEntry } from '@ecopages/content-processor/types';
import type { PluggableList } from 'unified';
import type { ComponentRules } from '../extract/component-rules.ts';
import type { DocsSections, LlmsTxtOptions } from './llms-txt.ts';

/**
 * The features a docs site turns on. Each is off when absent, and turning one on adds its plugin, its Generated File
 * factory or its links. The one interaction: with `markdownTwin` on, `llms.txt` links each page's twin instead of
 * its HTML page.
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

export type DefineDocsOptions<
	TFeatures extends DocsFeatures = DocsFeatures,
	TFrontmatter extends Record<string, unknown> = Record<string, unknown>,
> = {
	site: {
		/** The site origin absolute links use, such as `https://docs.example.com`. */
		origin: string;
	};
	collection: DocsCollectionOptions<TFrontmatter>;
	/** Sidebar sections in display order, keyed by the first slug segment. Extra fields, such as an icon, are kept. */
	sections: DocsSections;
	/**
	 * Plugins added after the kit's own. `remarkPlugins` also run when a page is extracted, so give only plugins
	 * that change what the page says, such as an include; give a plugin that only changes how it looks to
	 * `presentationRemarkPlugins`.
	 */
	mdx?: {
		remarkPlugins?: PluggableList;
		presentationRemarkPlugins?: PluggableList;
		rehypePlugins?: PluggableList;
	};
	features?: TFeatures;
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
	site: true,
	collection: true,
	sections: true,
	mdx: true,
	features: true,
	extract: true,
});
const SITE_KEYS = keysOf<DefineDocsOptions['site']>({ origin: true });
const COLLECTION_KEYS = keysOf<DocsCollectionOptions<Record<string, unknown>>>({
	name: true,
	contentDir: true,
	schema: true,
	orderBy: true,
	entryType: true,
});
const MDX_KEYS = keysOf<Defined<DefineDocsOptions['mdx']>>({
	remarkPlugins: true,
	presentationRemarkPlugins: true,
	rehypePlugins: true,
});
const FEATURE_KEYS = keysOf<DocsFeatures>({ mermaid: true, markdownTwin: true, llmsTxt: true });
const LLMS_TXT_KEYS = keysOf<LlmsTxtOptions>({ title: true, summary: true, preamble: true, extraSections: true });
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

function checkPluginList(value: Record<string, unknown>, name: string) {
	if (value[name] !== undefined && !Array.isArray(value[name])) fail(`mdx.${name}`, 'must be an array of plugins.');
}

function checkLlmsTxt(value: unknown) {
	const llmsTxt = checkObject(value, 'features.llmsTxt', LLMS_TXT_KEYS);
	if (typeof llmsTxt.title !== 'string' || llmsTxt.title === '')
		fail('features.llmsTxt.title', 'must be a non-empty string.');
	checkOptional(llmsTxt, 'features.llmsTxt', 'summary', 'string');
	checkOptional(llmsTxt, 'features.llmsTxt', 'preamble', 'string');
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

function checkSite(value: unknown) {
	const site = checkObject(value, 'site', SITE_KEYS);
	if (typeof site.origin !== 'string' || !URL.canParse(site.origin)) fail('site.origin', 'must be an absolute URL.');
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

function checkMdx(value: unknown) {
	const mdx = checkObject(value, 'mdx', MDX_KEYS);
	for (const name of MDX_KEYS) checkPluginList(mdx, name);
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
	checkSite(root.site);
	checkCollection(root.collection);
	checkSections(root.sections);
	if (root.mdx !== undefined) checkMdx(root.mdx);
	if (root.features !== undefined) checkFeatures(root.features);
	if (root.extract !== undefined) checkExtract(root.extract);
}
