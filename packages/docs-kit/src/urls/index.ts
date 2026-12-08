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
 * Pathnames are root-relative (`/docs/guides/intro`) and `absolute()` prefixes the site origin. Serving the site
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
	/** An absolute URL for a root-relative pathname, on the site origin. */
	absolute(pathname: string): string;
};

/** The `defineDocs()` options URLs depend on, so a Page can build the same URLs without loading build tooling. */
export type DocsUrlsOptions = {
	site: {
		/** The site origin, such as `https://docs.example.com`; a trailing slash is dropped. */
		origin: string;
	};
	features?: { markdownTwin?: boolean };
};

/**
 * Builds the docs URLs from the site's options.
 *
 * @remarks
 * `defineDocs()` calls it with its own options, and a Page, which must not import the build-time config, calls it
 * with the same options object, so both build the same URLs.
 */
export function createDocsUrls({ site, features }: DocsUrlsOptions): DocsUrls {
	const base = site.origin.replace(/\/+$/u, '');
	const markdownTwin = features?.markdownTwin === true;
	return {
		page: ({ slug }) => `${DOCS_ROOT}/${slug}`,
		markdownTwin: ({ slug, llms }) => (markdownTwin && llms !== false ? `${DOCS_ROOT}/${slug}.md` : null),
		llmsTxt: () => '/llms.txt',
		absolute: (pathname) => {
			if (!pathname || pathname === '/') return `${base}/`;
			return `${base}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
		},
	};
}
