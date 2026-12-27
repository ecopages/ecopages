import type { EcoPagesUserConfig } from '@ecopages/core/config';
import { CONTENT_PROCESSOR_NAME, type ContentCollectionDefinition } from '@ecopages/content-processor';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { normalizeBasePath } from '@ecopages/core/integration';
import { Processor } from '@ecopages/core/processor';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { Docs } from '../config/define-docs.ts';
import { AGENT_SKILLS_ROOT, SEARCH_INDEX_PATH, underDocsRoot } from '../config/urls.ts';
import { DOCS_VERSION_ENV, docsBuildVersion, isDocsVersionId, toDocsVersionId } from '../config/versions.ts';
import { docsMdx, type DocsMdxPlugins } from '../mdx/docs-mdx.ts';
import { DOCS_KIT_PROCESSOR_NAME, type SiteRemarkPlugins } from '../mdx/site-remark-plugins.ts';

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
		...(features.homeTwin ? [routeFileOf(urls.homeTwin())] : []),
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
 * loads, before core resolves `rootDir` from the loader's working directory. It contributes no build plugin. It also
 * carries the site's content plugins to the route files (`readSiteRemarkPlugins`), which get the app config.
 */
class DocsRouteFilesCheck extends Processor implements SiteRemarkPlugins {
	private readonly docs: Docs;
	readonly siteRemarkPlugins: SiteRemarkPlugins['siteRemarkPlugins'];

	constructor(docs: Docs, siteRemarkPlugins: SiteRemarkPlugins['siteRemarkPlugins']) {
		super({ name: DOCS_KIT_PROCESSOR_NAME });
		this.docs = docs;
		this.siteRemarkPlugins = siteRemarkPlugins;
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
		if (Object.hasOwn(docs.collections, name)) {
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

/**
 * The snapshot id `ECOPAGES_DOCS_VERSION` names, or `undefined` for a build of the current docs, when it is unset or
 * empty.
 *
 * @remarks
 * A version id, such as `0.12` or `1`, is used as it is; `package` reads the version of the site's `package.json`, at
 * the config's `rootDir`, or the working directory when the config sets none, since it runs before core resolves the
 * root, and cuts it to its minor or its major by `features.versions.per`.
 *
 * @throws When the variable is set while the `versions` feature is off, or names no version.
 */
function snapshotVersion(docs: Docs, rootDir: string): string | undefined {
	const value = process.env[DOCS_VERSION_ENV]?.trim();
	if (!value) return undefined;
	const { versions } = docs.features;
	if (!versions) {
		throw new Error(
			`[@ecopages/docs-kit] ${DOCS_VERSION_ENV} is set, but features.versions is off. Turn it on in defineDocs() to build a docs snapshot.`,
		);
	}
	if (value !== 'package') {
		if (isDocsVersionId(value)) return value;
		throw new Error(
			`[@ecopages/docs-kit] ${DOCS_VERSION_ENV} must be a version id such as "0.12" or "1", or "package". Got ${JSON.stringify(value)}.`,
		);
	}
	const packageFile = path.join(rootDir, 'package.json');
	const { version } = JSON.parse(fileSystem.readFileSync(packageFile)) as { version?: unknown };
	const id = typeof version === 'string' ? toDocsVersionId(version, versions.per) : undefined;
	if (id) return id;
	throw new Error(
		`[@ecopages/docs-kit] ${DOCS_VERSION_ENV}=package, but ${packageFile} has no version such as "0.12.3".`,
	);
}

/**
 * The `basePath` of the build: the site's, or, for a snapshot, the site's followed by the snapshot's version id.
 *
 * @throws When the `versions` feature is on and the site's own `basePath` ends in a version id, which pages would
 * read as a snapshot's ({@link docsBuildVersion}).
 */
function buildBasePath(docs: Docs, basePath: string | undefined, snapshot: string | undefined): string | undefined {
	if (!docs.features.versions) return basePath;
	const site = normalizeBasePath(basePath ?? '');
	if (docsBuildVersion(site).kind === 'snapshot') {
		throw new Error(
			`[@ecopages/docs-kit] withDocs(): basePath ${JSON.stringify(basePath)} ends in a version, which the versions feature reserves for snapshots. Serve the site under another path.`,
		);
	}
	return snapshot ? `${site}/${snapshot}` : basePath;
}

function docsSitemap(
	docs: Docs,
	sitemap: EcoPagesUserConfig['sitemap'],
	snapshot: string | undefined,
): EcoPagesUserConfig['sitemap'] {
	return {
		enabled: true,
		...sitemap,
		...(snapshot ? { enabled: false } : {}),
		extraUrls: [...docs.sitemap.extraUrls, ...(sitemap?.extraUrls ?? [])],
		exclude: [...new Set(['/404', '/500', ...(sitemap?.exclude ?? [])])],
	};
}

/**
 * The app config of a docs site: `config` with the Ecopages JSX Integration and its MDX preset, the content
 * processor with the docs collection, the docs sitemap URLs, `defaultMetadata` from `site`, and the content
 * directories watched in development. With the `versions` feature on and `ECOPAGES_DOCS_VERSION` set, it is the config
 * of that version's snapshot: `basePath` gains the version id, every page defaults to `noindex`, and no sitemap is
 * written.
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
 * `options.collections` reuses the name of the docs collection, or, for the `versions` feature, when
 * `ECOPAGES_DOCS_VERSION` names no version, is set while the feature is off, or the site's `basePath` ends in a version
 * id. The build and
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
	const snapshot = snapshotVersion(docs, path.resolve(config.rootDir ?? path.cwd()));
	const basePath = buildBasePath(docs, config.basePath, snapshot);
	return {
		...config,
		...(basePath === undefined ? {} : { basePath }),
		sitemap: docsSitemap(docs, config.sitemap, snapshot),
		defaultMetadata: {
			title: site.title,
			description: site.description,
			...(site.image ? { image: site.image } : {}),
			...config.defaultMetadata,
			...(snapshot ? { robots: { ...config.defaultMetadata?.robots, index: false } } : {}),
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
			new DocsRouteFilesCheck(docs, options.mdx?.remarkPlugins ?? []),
			...(config.processors ?? []),
		],
	};
}
