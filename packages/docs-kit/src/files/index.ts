import { eco, type EcoPagesAppConfig, type GeneratedFile } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { PluggableList } from 'unified';
import type { Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import { flattenDocsNav } from '../components/adjacent-nav.ts';
import { AGENT_SKILLS_ROOT, docsEntryPath } from '../config/urls.ts';
import { contentRemarkPlugins } from '../mdx/content-remark-plugins.ts';
import { readSiteRemarkPlugins } from '../mdx/site-remark-plugins.ts';
import { miniSearchProvider } from '../search/minisearch.ts';
import type { SearchProvider } from '../search/types.ts';
import { extractEntry } from './extract-entry.ts';
import { findAgentSkillFile, readAgentSkills, renderAgentSkillsIndex } from './agent-skills.ts';
import { renderHomeMarkdown } from './home-markdown.ts';
import { renderLlmsTxt } from './llms-txt.ts';
import { renderNotFoundMarkdown, type NotFoundLink } from './not-found-markdown.ts';
import { badgeOf, docsSearchPage, searchRecordsOf, type SearchPage } from './search-records.ts';
import { extractSectionIndex, sectionIndexes } from './section-index.ts';
import type { SearchRecord } from '../search/types.ts';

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
 * @remarks
 * A section without a landing page lists the landing page `docsPage()` generates for it first, as an authored one is,
 * when the section lists any page.
 *
 * @throws When `features.llmsTxt` is off: the route file and the config disagree, so the build fails instead of
 * serving an index the site turned off.
 */
export function llmsTxtFile(docs: Docs, entries: readonly DocsEntry[]): GeneratedFile {
	const options = docs.features.llmsTxt;
	if (!options) {
		throw new Error(
			'[@ecopages/docs-kit] A route file exports llmsTxtFile(), but features.llmsTxt is off in defineDocs(). Turn the feature on, or delete the route file.',
		);
	}
	const listed = [
		...sectionIndexes(docs, entries)
			.filter((index) => index.pages.some((page) => page.llms !== false))
			.map((index) => index.entry),
		...entries,
	];
	return eco.file({
		content: async ({ appConfig }) =>
			renderLlmsTxt(listed, {
				options,
				sections: docs.sections,
				badge: (key) => docs.badge(key),
				urls: docs.urls,
				preamble: options.preambleFile && (await readPreamble(appConfig, options.preambleFile)),
			}),
	});
}

/**
 * The Markdown twin of every page that has one, for `src/pages/<root>/[...slug].md.file.ts` under the docs root,
 * `src/pages/docs/[...slug].md.file.ts` by default or `src/pages/[...slug].md.file.ts` for `/`:
 * `export default markdownTwinFile(docs, entries)`.
 *
 * @remarks
 * A page has a twin when `docs.urls.markdownTwin(entry)` says so: the `markdownTwin` feature is on and the entry does
 * not set `llms: false`. With the feature off the route lists no path. The twin runs the content plugins the site
 * gave `withDocs()`, so it reads what the page shows; `remarkPlugins` replaces that list. The landing page
 * `docsPage()` generates for a section without one has a twin too, at `<root>/<section>.md`: the section's title over
 * a list of its pages.
 */
export function markdownTwinFile(
	docs: Docs,
	entries: readonly DocsEntry[],
	options: { remarkPlugins?: PluggableList } = {},
): GeneratedFile {
	const twins = entries.filter((entry) => docs.urls.markdownTwin(entry) !== null);
	const indexes = sectionIndexes(docs, entries).filter((index) => docs.urls.markdownTwin(index.entry) !== null);
	return eco.file({
		paths: async () =>
			[...twins, ...indexes.map((index) => index.entry)].map((entry) => ({
				params: { slug: docsEntryPath(entry.slug).split('/') },
			})),
		content: async ({ params, appConfig }) => {
			const path = Array.isArray(params.slug) ? params.slug.join('/') : params.slug;
			const index = indexes.find((candidate) => docsEntryPath(candidate.entry.slug) === path);
			if (index) return extractSectionIndex(docs, index).markdown;
			const entry = twins.find((candidate) => docsEntryPath(candidate.slug) === path);
			if (!entry) throw HttpError.NotFound(`No docs page has the Markdown twin "${path}".`);
			const remarkPlugins = contentRemarkPlugins(options.remarkPlugins ?? readSiteRemarkPlugins(appConfig));
			return (await extractEntry(docs, entry, appConfig, remarkPlugins)).markdown;
		},
	});
}

/**
 * `/404.md`, the not-found page's Markdown twin, for `src/pages/404.md.file.ts`:
 * `export default notFoundTwinFile(docs, entries)`.
 *
 * @remarks
 * It links the first docs page in sidebar order, `flattenDocsNav()`'s first, as `docsErrorPage()` does, so a
 * section's landing page comes before the section's other pages (its Markdown twin when it has one), `llms.txt` when that feature is on, the sitemap
 * when the app writes one, and the home page, each absolute on the app's `baseUrl`. Core answers a missing path with
 * it, at status 404, when the request prefers Markdown.
 *
 * @throws When `features.notFoundTwin` is off, as {@link llmsTxtFile} does for its feature.
 */
export function notFoundTwinFile(docs: Docs, entries: readonly DocsEntry[]): GeneratedFile {
	if (!docs.features.notFoundTwin) {
		throw new Error(
			'[@ecopages/docs-kit] A route file exports notFoundTwinFile(), but features.notFoundTwin is off in defineDocs(). Turn the feature on, or delete the route file.',
		);
	}
	const firstHref = flattenDocsNav(docs.nav(entries))[0]?.href;
	const first = entries.find((entry) => docs.urls.page(entry) === firstHref);
	return eco.file({
		content: ({ appConfig }) => {
			const { urls } = docs;
			const links: NotFoundLink[] = [];
			if (first) {
				const twin = urls.markdownTwin(first);
				links.push({
					title: docs.labels.docsIndex,
					url: urls.absolute(twin ?? urls.page(first)),
					note: `start at ${first.title}`,
				});
			}
			if (docs.features.llmsTxt) {
				links.push({
					title: 'llms.txt',
					url: urls.absolute(urls.llmsTxt()),
					note: docs.labels.llmsTxtNote,
				});
			}
			if (appConfig.sitemapPath) {
				links.push({ title: 'Sitemap', url: urls.absolute(appConfig.sitemapPath), note: 'every public URL' });
			}
			links.push({ title: 'Home', url: urls.absolute('/') });
			return renderNotFoundMarkdown(docs.site.title, links);
		},
	});
}

/**
 * `/index.md`, the home page's Markdown twin, for `src/pages/index.md.file.ts`:
 * `export default homeTwinFile(docs, entries)`.
 *
 * @remarks
 * The home page is the site's own Page, so the twin is built from the config and not read from it: the site's title
 * and description over the same page index as `llms.txt`, each link absolute on the app's `baseUrl`, then a link to
 * `llms.txt` itself when that feature is on. Core answers `/` with it when the request prefers Markdown.
 *
 * @throws When `features.homeTwin` is off, as {@link llmsTxtFile} does for its feature.
 */
export function homeTwinFile(docs: Docs, entries: readonly DocsEntry[]): GeneratedFile {
	if (!docs.features.homeTwin) {
		throw new Error(
			'[@ecopages/docs-kit] A route file exports homeTwinFile(), but features.homeTwin is off in defineDocs(). Turn the feature on, or delete the route file.',
		);
	}
	const listed = [
		...sectionIndexes(docs, entries)
			.filter((index) => index.pages.some((page) => page.llms !== false))
			.map((index) => index.entry),
		...entries,
	];
	return eco.file({
		content: () =>
			renderHomeMarkdown(listed, {
				title: docs.site.title,
				description: docs.site.description,
				sections: docs.sections,
				badge: (key) => docs.badge(key),
				urls: docs.urls,
				llmsTxt: docs.features.llmsTxt !== false,
			}),
	});
}

function requireAgentSkills(docs: Docs, factory: string) {
	const options = docs.features.agentSkills;
	if (!options) {
		throw new Error(
			`[@ecopages/docs-kit] A route file exports ${factory}(), but features.agentSkills is not set in defineDocs(). Set it, or delete the route file.`,
		);
	}
	return options;
}

/**
 * The Agent Skills Discovery index, for `src/pages/.well-known/agent-skills/index.json.file.ts`:
 * `export default agentSkillsIndexFile(docs)`.
 *
 * @remarks
 * It lists each skill of `features.agentSkills.skills` as a `skill-md` entry with the SHA-256 digest of its
 * `SKILL.md`, read when `content` runs, so an edit shows on the next request in development.
 *
 * @throws When `features.agentSkills` is not set; when `content` runs, when a skill folder or its frontmatter is
 * invalid.
 */
export function agentSkillsIndexFile(docs: Docs): GeneratedFile {
	const { skills } = requireAgentSkills(docs, 'agentSkillsIndexFile');
	return eco.file({
		content: async ({ appConfig }) =>
			renderAgentSkillsIndex(await readAgentSkills(appConfig.absolutePaths.srcDir, skills)),
	});
}

/**
 * Every Markdown file of the site's skills, for `src/pages/.well-known/agent-skills/[...path].md.file.ts`:
 * `export default agentSkillFiles(docs)`.
 *
 * @remarks
 * A skill's files are served under `/.well-known/agent-skills/<name>/`, keeping their paths in its folder, so
 * `SKILL.md` and the files it links resolve as they do in the repository.
 *
 * @throws When `features.agentSkills` is not set.
 */
export function agentSkillFiles(docs: Docs): GeneratedFile {
	const { skills } = requireAgentSkills(docs, 'agentSkillFiles');
	return eco.file({
		paths: async ({ appConfig }) =>
			(await readAgentSkills(appConfig.absolutePaths.srcDir, skills)).flatMap((skill) =>
				skill.files.map((file) => ({
					params: { path: [skill.name, ...file.replace(/\.md$/u, '').split('/')] },
				})),
			),
		content: async ({ params, appConfig }) => {
			const segments = [params.path ?? []].flat();
			const file = findAgentSkillFile(appConfig.absolutePaths.srcDir, skills, segments);
			if (!file)
				throw HttpError.NotFound(`No agent skill file at ${AGENT_SKILLS_ROOT}/${segments.join('/')}.md.`);
			return fileSystem.readFile(file);
		},
	});
}

/**
 * Another content collection with a search index of its own, such as a `/dev` area with a sidebar of its own.
 *
 * @remarks
 * Its pages are the site's, outside `docs.urls` and `docs.sections`, so the site gives each page's Site Path and the
 * section its records show. Extraction reads each page through the content processor under `name`, with the same
 * component rules and content plugins as the docs pages.
 */
export type SearchIndexCollection = {
	/** The content collection's name, `ecopages:content/<name>`. */
	name: string;
	/** The collection's pages; one with `search: false` is left out. */
	pages: readonly { entry: DocsEntry; path: string; section: string }[];
};

type SearchIndexOptions = {
	/** Replaces the content plugins the site gave `withDocs()`. */
	remarkPlugins?: PluggableList;
	provider?: SearchProvider;
};

/** One content collection's index: its records, written with the Search provider when `content` runs. */
function searchIndexOf(
	docs: Docs,
	factory: string,
	collectionName: string,
	pages: readonly { entry: DocsEntry; page: () => SearchPage }[],
	options: SearchIndexOptions,
	generatedRecords: () => SearchRecord[] = () => [],
): GeneratedFile {
	if (!docs.features.search) {
		throw new Error(
			`[@ecopages/docs-kit] A route file exports ${factory}(), but features.search is off in defineDocs(). Turn the feature on, or delete the route file.`,
		);
	}
	const provider = options.provider ?? miniSearchProvider;
	return eco.file({
		content: async ({ appConfig }) => {
			const remarkPlugins = contentRemarkPlugins(options.remarkPlugins ?? readSiteRemarkPlugins(appConfig));
			const records = await Promise.all(
				pages
					.filter(({ entry }) => entry.search !== false)
					.map(async ({ entry, page }) =>
						searchRecordsOf(
							page(),
							await extractEntry(docs, entry, appConfig, remarkPlugins, collectionName),
						),
					),
			);
			return provider.write([...generatedRecords(), ...records.flat()]);
		},
	});
}

/**
 * The search index of the docs collection, for `src/pages/search-index.json.file.ts`:
 * `export default searchIndexFile(docs, entries)`.
 *
 * @throws When `features.search` is off, as {@link llmsTxtFile} does for its feature.
 *
 * @remarks
 * It holds the Search records of every page without `search: false`, read through Extraction, so each section links
 * to the heading id its page renders; whether a page has a Markdown twin or is listed in `llms.txt` does not matter.
 * A docs page's section is the sidebar title of its first slug segment, or the segment itself when the site does not
 * declare it, as in `llms.txt`. `provider` writes the index, MiniSearch by default; the site's `DocsSearch` loads it
 * with the same provider. The records run the site's content plugins, as `markdownTwinFile()` does. The route file's path must be the one `docs.urls.searchIndex()` gives. Record URLs are built
 * when `content` runs, since `docs.urls.href()` reads the app's `basePath` then. The landing page `docsPage()`
 * generates for a section without one has a record too, under its section, whose text lists the section's pages.
 * Another collection has an index of its own, see {@link collectionSearchIndexFile}.
 */
export function searchIndexFile(
	docs: Docs,
	entries: readonly DocsEntry[],
	options: SearchIndexOptions = {},
): GeneratedFile {
	const indexes = sectionIndexes(docs, entries).filter((index) => index.pages.some((page) => page.search !== false));
	return searchIndexOf(
		docs,
		'searchIndexFile',
		docs.collectionName,
		entries.map((entry) => ({ entry, page: () => docsSearchPage(docs, entry) })),
		options,
		() =>
			indexes.flatMap((index) =>
				searchRecordsOf(docsSearchPage(docs, index.entry), extractSectionIndex(docs, index)),
			),
	);
}

/**
 * The search index of another content collection, for a route file of its own, such as `src/pages/dev/search-index.json.file.ts`:
 * `export default collectionSearchIndexFile(docs, { name, pages })`.
 *
 * @throws When `features.search` is off.
 *
 * @remarks
 * A collection's index holds only its own pages, so a search from its layouts neither pays for the docs index nor
 * finds the docs pages: the layout names the index with `searchIndex`, the Site Path of the route file. Record ids are the page slug, as in the docs index, since the two indexes
 * are never merged.
 */
export function collectionSearchIndexFile(
	docs: Docs,
	collection: SearchIndexCollection,
	options: SearchIndexOptions = {},
): GeneratedFile {
	return searchIndexOf(
		docs,
		'collectionSearchIndexFile',
		collection.name,
		collection.pages.map(({ entry, path, section }) => ({
			entry,
			page: () => ({ key: entry.slug, url: docs.urls.href(path), section, ...badgeOf(docs, entry) }),
		})),
		options,
	);
}
export { AGENT_SKILLS_DISCOVERY_SCHEMA, type AgentSkillsIndex, type AgentSkillsIndexEntry } from './agent-skills.ts';
