import type { EcoPagesUserConfig } from '@ecopages/core/config';
import { CONTENT_PROCESSOR_NAME, type ContentCollectionDefinition } from '@ecopages/content-processor';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { Processor } from '@ecopages/core/processor';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { Docs } from '../config/define-docs.ts';
import { AGENT_SKILLS_ROOT, SEARCH_INDEX_PATH, underDocsRoot } from '../config/urls.ts';
import { docsMdx, type DocsMdxPlugins } from '../mdx/docs-mdx.ts';

/** The name `ecopagesJsxPlugin()` registers under. */
const ECOPAGES_JSX_PLUGIN_NAME = 'ecopages-jsx';

export type WithDocsOptions = {
	/** The site's own MDX plugins, added after the kit's; see `docsMdx()`. */
	mdx?: DocsMdxPlugins;
	/** The Ecopages JSX template extensions. Defaults to `['.tsx']`. */
	extensions?: string[];
	/** More content collections, such as a `/dev` area, registered beside the docs collection. */
	collections?: Record<string, ContentCollectionDefinition>;
};

/** The route file of the Generated File at a Site Path, relative to the pages directory, without its extension. */
function routeFileOf(sitePath: string): string {
	return `${sitePath.slice(1)}.file`;
}

/** The route file each feature needs, relative to the pages directory, without its `.ts` or `.js` extension. */
function featureRouteFiles(docs: Docs): string[] {
	const { features, urls } = docs;
	return [
		...(features.markdownTwin ? [routeFileOf(underDocsRoot(docs.root, '[...slug].md'))] : []),
		...(features.llmsTxt ? [routeFileOf(urls.llmsTxt())] : []),
		...(features.search ? [routeFileOf(SEARCH_INDEX_PATH)] : []),
		...(features.notFoundTwin ? [routeFileOf(urls.notFoundTwin())] : []),
		...(features.agentSkills
			? [routeFileOf(urls.agentSkillsIndex()), routeFileOf(`${AGENT_SKILLS_ROOT}/[...path].md`)]
			: []),
	];
}

/**
 * Fails the build and the dev server's start, naming the file, when the route file of a feature that is on is
 * missing.
 *
 * @remarks
 * A Processor, since only its `setup()` sees the finalized pages directory: `withDocs()` runs while the config module
 * loads, before core resolves `rootDir` from the loader's working directory. It contributes no build plugin.
 */
class DocsRouteFilesCheck extends Processor {
	private readonly docs: Docs;

	constructor(docs: Docs) {
		super({ name: '@ecopages/docs-kit' });
		this.docs = docs;
	}

	async setup(): Promise<void> {
		const pagesDir = this.context!.config.absolutePaths.pagesDir;
		for (const route of featureRouteFiles(this.docs)) {
			if (['.ts', '.js'].some((extension) => fileSystem.exists(path.join(pagesDir, `${route}${extension}`)))) {
				continue;
			}
			throw new Error(
				`[@ecopages/docs-kit] ${path.join(pagesDir, `${route}.ts`)} is missing. Add it, or turn its feature off in defineDocs().`,
			);
		}
	}
}

/** The kit's collection beside `extra`, failing when an extra one reuses the kit's collection name. */
function mergeCollections(
	docs: Docs,
	extra: Record<string, ContentCollectionDefinition> = {},
): Record<string, ContentCollectionDefinition> {
	for (const name of Object.keys(extra)) {
		if (name in docs.collections) {
			throw new Error(
				`[@ecopages/docs-kit] withDocs(): options.collections has a collection named "${name}", which the docs collection already uses. Rename it, or set another \`collection.name\` in defineDocs().`,
			);
		}
	}
	return { ...docs.collections, ...extra };
}

/** Fails when `config` registers what `withDocs()` adds itself. */
function assertNoOwnedPlugins(config: EcoPagesUserConfig): void {
	if (config.integrations?.some((integration) => integration.name === ECOPAGES_JSX_PLUGIN_NAME)) {
		throw new Error(
			'[@ecopages/docs-kit] withDocs(): config.integrations registers ecopagesJsxPlugin(), which withDocs() adds. Pass its extensions and MDX plugins to withDocs() instead.',
		);
	}
	if (config.processors?.some((processor) => processor.name === CONTENT_PROCESSOR_NAME)) {
		throw new Error(
			'[@ecopages/docs-kit] withDocs(): config.processors registers contentProcessorPlugin(), which withDocs() adds. Pass more collections to withDocs() instead.',
		);
	}
}

function docsSitemap(docs: Docs, sitemap: EcoPagesUserConfig['sitemap']): EcoPagesUserConfig['sitemap'] {
	return {
		enabled: true,
		...sitemap,
		extraUrls: [...docs.sitemap.extraUrls, ...(sitemap?.extraUrls ?? [])],
		exclude: [...new Set(['/404', '/500', ...(sitemap?.exclude ?? [])])],
	};
}

/**
 * The app config of a docs site: `config` with the Ecopages JSX Integration and its MDX preset, the content
 * processor with the docs collection, the docs sitemap URLs, `defaultMetadata` from `site`, and the content
 * directories watched in development.
 *
 * ```ts
 * export default defineConfig(withDocs(docs, { processors: [lightningCssProcessorPlugin(...)] }));
 * ```
 *
 * @remarks
 * Build-only: it loads the MDX tooling, so only `eco.config.ts` imports it. The Integration and the content
 * processor come before the site's own. `config.defaultMetadata` and `config.sitemap` are merged over the kit's.
 *
 * @throws When `config` registers Ecopages JSX or the content processor itself, which `withDocs()` owns, or when
 * `options.collections` reuses the name of the docs collection. The build and
 * the dev server's start fail, naming the file, when the route file of a feature that is on is missing.
 */
export function withDocs(
	docs: Docs,
	config: EcoPagesUserConfig = {},
	options: WithDocsOptions = {},
): EcoPagesUserConfig {
	assertNoOwnedPlugins(config);
	const srcDir = config.srcDir ?? 'src';
	const collections = mergeCollections(docs, options.collections);
	const { site } = docs;
	return {
		...config,
		sitemap: docsSitemap(docs, config.sitemap),
		defaultMetadata: {
			title: site.title,
			description: site.description,
			...(site.image ? { image: site.image } : {}),
			...config.defaultMetadata,
		},
		additionalWatchPaths: [
			...new Set([
				...Object.values(collections).map((collection) => path.join(srcDir, collection.contentDir)),
				...(config.additionalWatchPaths ?? []),
			]),
		],
		integrations: [
			ecopagesJsxPlugin({ extensions: options.extensions ?? ['.tsx'], mdx: docsMdx(docs, options.mdx) }),
			...(config.integrations ?? []),
		],
		processors: [
			contentProcessorPlugin({ options: { collections } }),
			new DocsRouteFilesCheck(docs),
			...(config.processors ?? []),
		],
	};
}
