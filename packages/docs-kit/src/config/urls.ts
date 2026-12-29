import { getBasePath, getBaseUrl, toAbsoluteUrl, toPagePath, withBasePath } from '@ecopages/core';
import { docsBuildVersion, VERSIONS_MANIFEST_FILE, type DocsBuildVersion } from './versions.ts';

/** The default `root` of `defineDocs()`, the Site Path every docs page and Markdown twin is served under. */
export const DEFAULT_DOCS_ROOT = '/docs';

/** Site Path prefix of the agent skills a site publishes, the Well-Known URI of Agent Skills Discovery. */
export const AGENT_SKILLS_ROOT = '/.well-known/agent-skills';
/** The Site Path of the docs collection's search index, which `searchIndexFile()` writes. */
export const SEARCH_INDEX_PATH = '/search-index.json';

/** The index file name for a section landing page (`<section>/index.mdx`) or group parent page (`<section>/<group>/index.mdx`). */
const LANDING_SEGMENT = 'index';

/** Whether an entry is its section's landing page, `content/docs/<section>/index.mdx`. */
export function isDocsLanding(entry: { segments: readonly string[] }): boolean {
	return entry.segments.length === 2 && entry.segments[1] === LANDING_SEGMENT;
}

/** Whether an entry is a nested page group's parent page, `content/docs/<section>/<group>/index.mdx`. */
export function isDocsGroupIndex(entry: { segments: readonly string[] }): boolean {
	return entry.segments.length === 3 && entry.segments[2] === LANDING_SEGMENT;
}

/**
 * The path of an entry under the docs root: its slug, or the folder alone for a section's landing page
 * (`<section>/index`) or a nested group's parent page (`<section>/<group>/index`), so with the default root
 * `guides/index` is served at `/docs/guides/` (`/docs/guides.md`) and `integrations/react/index` at
 * `/docs/integrations/react/` (`/docs/integrations/react.md`).
 */
export function docsEntryPath(slug: string): string {
	const segments = slug.split('/');
	if (isDocsLanding({ segments })) return segments[0]!;
	if (isDocsGroupIndex({ segments })) return `${segments[0]}/${segments[1]}`;
	return slug;
}

/**
 * The Site Path of `path` under the docs `root`: `/docs/guides/intro` under `/docs`, `/guides/intro` under `/`.
 *
 * @remarks
 * `path` is relative, without a leading slash, such as an entry path or a route pattern like `[...slug].md`.
 */
export function underDocsRoot(root: string, path: string): string {
	return root === '/' ? `/${path}` : `${root}/${path}`;
}

/** The entry fields a URL depends on. */
export type DocsUrlEntry = {
	slug: string;
	llms?: boolean;
};

/**
 * Every URL the kit emits, built in one place.
 *
 * @remarks
 * `page`, `markdownTwin` and `llmsTxt` return Site Paths (`/docs/guides/intro/` under the default root), the paths a
 * route, a sitemap entry and a nav lookup compare, which do not depend on where the site is served. `page` spells a
 * page's path with `toPagePath()`, so every link, nav item, breadcrumb, search record and canonical URL the kit writes
 * is the URL the build serves; a Markdown twin stays `<path>.md`. A link
 * turns a Site Path into the URL the browser requests with `href()`, which adds the app's `basePath`, and an absolute
 * URL with `absolute()`, which adds the app's `baseUrl` and the `basePath`. All of them read the app's settings when
 * they are called, so call them while a Page renders or a Generated File's `content` runs, not at the top level of a
 * module.
 */
export type DocsUrls = {
	/**
	 * The Site Path of a docs page, `<root>/<section>/<slug>/`, `<root>/<section>/` for a section's landing page, or
	 * `<root>/<section>/<group>/` for a nested group's parent page: `/docs/guides/intro/` under the default root,
	 * `/guides/intro/` under `/`.
	 */
	page(entry: Pick<DocsUrlEntry, 'slug'>): string;
	/**
	 * The Site Path of a page's Markdown twin, `<root>/<section>/<slug>.md`, `<root>/<section>.md` for a section's
	 * landing page, or `<root>/<section>/<group>.md` for a nested group's parent page, or `null` when it has none:
	 * the `markdownTwin` feature is off, or the entry sets `llms: false`.
	 */
	markdownTwin(entry: DocsUrlEntry): string | null;
	/** The Site Path of the `llms.txt` index. */
	llmsTxt(): string;
	/** The Site Path of the not-found page's Markdown twin, `/404.md`. */
	notFoundTwin(): string;
	/** The Site Path of the home page's Markdown twin, `/index.md`. */
	homeTwin(): string;
	/** The Site Path of the agent skills discovery index, `/.well-known/agent-skills/index.json`. */
	agentSkillsIndex(): string;
	/**
	 * The URL the browser loads the search index from, which `searchIndexFile()` writes and `DocsSearch` fetches: the
	 * index's Site Path, `/search-index.json`, under the app's `basePath`.
	 */
	searchIndex(): string;
	/**
	 * The `href` a link writes: a Site Path under the app's `basePath`, or an absolute `http(s)` URL unchanged.
	 *
	 * @throws {TypeError} When `target` is neither: a relative path or a protocol-relative `//host` URL.
	 */
	href(target: string): string;
	/**
	 * The absolute URL of a Site Path: the app's `baseUrl`, its `basePath`, then `path`. An absolute `http(s)` URL is
	 * returned unchanged.
	 *
	 * @throws {TypeError} When `path` is neither a Site Path nor an absolute `http(s)` URL.
	 */
	absolute(path: string): string;
	/**
	 * The canonical URL of the page at a Site Path, spelled with `toPagePath()`: `absolute(path)`, or, on a
	 * snapshot of the `versions` feature, the same page on the current docs, at the site's own `basePath`. An absolute
	 * `http(s)` URL is returned unchanged.
	 */
	canonical(path: string): string;
	/** The URL of the site's `versions.json`, at the site's own `basePath`: `/versions.json` by default. */
	versionsManifest(): string;
	/**
	 * Whether the build running the render is the current docs or a snapshot, read from the app's `basePath`; always
	 * `current` while the `versions` feature is off.
	 */
	buildVersion(): DocsBuildVersion;
};

/**
 * Builds the docs URLs of a site whose docs live under `root`, a normalized Site Path, with Markdown twins on or off,
 * and the `versions` feature on or off.
 */
export function createDocsUrls(root: string, markdownTwin: boolean, versions = false): DocsUrls {
	const entryPath = (slug: string) => docsEntryPath(slug).split('/').map(encodeURIComponent).join('/');
	const isAbsolute = (target: string) => /^https?:\/\//u.test(target);
	const absolute = (path: string) => (isAbsolute(path) ? path : toAbsoluteUrl(path));
	const buildVersion = (): DocsBuildVersion =>
		versions ? docsBuildVersion(getBasePath()) : { kind: 'current', siteBasePath: getBasePath() };
	const onCurrentSite = (path: string) => `${buildVersion().siteBasePath}${path}`;
	return {
		page: ({ slug }) => toPagePath(underDocsRoot(root, entryPath(slug))),
		markdownTwin: ({ slug, llms }) =>
			markdownTwin && llms !== false ? underDocsRoot(root, `${entryPath(slug)}.md`) : null,
		llmsTxt: () => '/llms.txt',
		notFoundTwin: () => '/404.md',
		homeTwin: () => '/index.md',
		agentSkillsIndex: () => `${AGENT_SKILLS_ROOT}/index.json`,
		searchIndex: () => withBasePath(SEARCH_INDEX_PATH),
		href: (target) => (isAbsolute(target) ? target : withBasePath(target)),
		absolute,
		canonical: (path) => {
			if (isAbsolute(path)) return path;
			const pagePath = toPagePath(path);
			return buildVersion().kind === 'current'
				? toAbsoluteUrl(pagePath)
				: `${getBaseUrl().replace(/\/+$/u, '')}${onCurrentSite(pagePath)}`;
		},
		versionsManifest: () => onCurrentSite(`/${VERSIONS_MANIFEST_FILE}`),
		buildVersion,
	};
}
