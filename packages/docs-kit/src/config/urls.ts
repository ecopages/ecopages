/** URL prefix of every docs page and Markdown twin. */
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
 * Pathnames are root-relative (`/docs/guides/intro`) and `absolute()` prefixes an origin: the app's `baseUrl`,
 * which a Generated File's `content` and a Page's build context receive as `appConfig.baseUrl`. Serving the site
 * under a sub-path changes this module only: once core exposes the app's base path, `page`, `markdownTwin` and
 * `absolute` add it here, and every page link, twin link and `llms.txt` entry follows.
 */
export type DocsUrls = {
	/** The pathname of a docs page: `/docs/<section>/<slug>`. */
	page(entry: Pick<DocsUrlEntry, 'slug'>): string;
	/**
	 * The pathname of a page's Markdown twin, `/docs/<section>/<slug>.md`, or `null` when it has none: the
	 * `markdownTwin` feature is off, or the entry sets `llms: false`.
	 */
	markdownTwin(entry: DocsUrlEntry): string | null;
	/** The pathname of the `llms.txt` index. */
	llmsTxt(): string;
	/** The pathname of the search index, which `searchIndexFile()` writes and `DocsSearch` loads. */
	searchIndex(): string;
	/** An absolute URL for a root-relative pathname, on `origin`, the app's `baseUrl`; a trailing slash is dropped. */
	absolute(pathname: string, origin: string): string;
};

/** Builds the docs URLs of a site whose Markdown twins are on or off. */
export function createDocsUrls(markdownTwin: boolean): DocsUrls {
	return {
		page: ({ slug }) => `${DOCS_ROOT}/${slug}`,
		markdownTwin: ({ slug, llms }) => (markdownTwin && llms !== false ? `${DOCS_ROOT}/${slug}.md` : null),
		llmsTxt: () => '/llms.txt',
		searchIndex: () => '/search-index.json',
		absolute: (pathname, origin) => {
			const base = origin.replace(/\/+$/u, '');
			if (!pathname || pathname === '/') return `${base}/`;
			return `${base}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
		},
	};
}
