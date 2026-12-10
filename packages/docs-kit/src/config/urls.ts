import { toAbsoluteUrl, withBasePath } from '@ecopages/core';

/** Site Path prefix of every docs page and Markdown twin. */
export const DOCS_ROOT = '/docs';

/** The entry fields a URL depends on. */
export type DocsUrlEntry = {
	slug: string;
	llms?: boolean;
};

/**
 * Every URL the kit emits, built in one place.
 *
 * @remarks
 * `page`, `markdownTwin` and `llmsTxt` return Site Paths (`/docs/guides/intro`), the paths a route, a sitemap entry
 * and a nav lookup compare, which do not depend on where the site is served. A link turns one into the URL the
 * browser requests with `href()`, which adds the app's `basePath`, and an absolute URL with `absolute()`, which adds
 * the origin and the `basePath`. Both read the `basePath` when they are called, so call them while a Page renders or
 * a Generated File's `content` runs, not at the top level of a module.
 */
export type DocsUrls = {
	/** The Site Path of a docs page: `/docs/<section>/<slug>`. */
	page(entry: Pick<DocsUrlEntry, 'slug'>): string;
	/**
	 * The Site Path of a page's Markdown twin, `/docs/<section>/<slug>.md`, or `null` when it has none: the
	 * `markdownTwin` feature is off, or the entry sets `llms: false`.
	 */
	markdownTwin(entry: DocsUrlEntry): string | null;
	/** The Site Path of the `llms.txt` index. */
	llmsTxt(): string;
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
	 * The absolute URL of a Site Path: `origin`, the app's `basePath`, then `path`.
	 *
	 * @param origin - The app's `baseUrl`, which a Generated File's `content` and a Page's hooks read from `appConfig`.
	 * @throws {TypeError} When `path` does not start with exactly one `/`.
	 */
	absolute(path: string, origin: string): string;
};

/** Builds the docs URLs of a site whose Markdown twins are on or off. */
export function createDocsUrls(markdownTwin: boolean): DocsUrls {
	return {
		page: ({ slug }) => `${DOCS_ROOT}/${slug}`,
		markdownTwin: ({ slug, llms }) => (markdownTwin && llms !== false ? `${DOCS_ROOT}/${slug}.md` : null),
		llmsTxt: () => '/llms.txt',
		searchIndex: () => withBasePath('/search-index.json'),
		href: (target) => (/^https?:\/\//u.test(target) ? target : withBasePath(target)),
		absolute: (path, origin) => toAbsoluteUrl(path, origin),
	};
}
