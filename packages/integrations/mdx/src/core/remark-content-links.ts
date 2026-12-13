import type { PageFormat } from '@ecopages/core';
import { formatPagePath } from '@ecopages/core/integration';
import type { Nodes, Root } from 'mdast';

/** Where the site is served and how it addresses its Pages: the app's `basePath` and `build.pageFormat`. */
export type ContentLinkOptions = {
	/** A normalized Base Path, `''` or `/seg[/seg]`. */
	basePath: string;
	pageFormat: PageFormat;
};

/** Whether a URL addresses a Page or a file, by the kind of node or JSX attribute it was written in. */
type ContentUrlKind = 'page' | 'file';

/** The JSX elements whose literal URL attribute is rewritten, by element name, with the kind of URL it holds. */
const JSX_URL_ATTRIBUTES: Readonly<Record<string, { name: string; kind: ContentUrlKind }>> = {
	a: { name: 'href', kind: 'page' },
	img: { name: 'src', kind: 'file' },
};

/** A last path segment that ends in a file extension, such as `llms.txt` or `logo.svg`. */
const FILE_EXTENSION = /\.[A-Za-z0-9]+$/u;

/**
 * The URL a page writes for a URL in its content: a root-relative `url` under `basePath`, and spelled in the page
 * format when it links a Page; any other URL is returned as written.
 *
 * @remarks
 * Content is written in Site Paths, as routes are, so `/llms.txt` means the site's `llms.txt` wherever the site is
 * served, and `/docs/intro` the Page at that route in either page format. A link whose last segment has no file
 * extension is read as a Page and spelled with core's page format rule (`/docs/intro/` for `'directory'`,
 * `/docs/intro` for `'file'`), so it points at the URL the build writes instead of one the server redirects. An
 * image, or a link with a file extension, keeps its path. A URL that already lies under `basePath`, by whole
 * segments, does not get the prefix twice. Query and hash are kept. An absolute or protocol-relative URL, a relative
 * path and a fragment-only link are not Site Paths and stay as written.
 *
 * @param kind - `'file'` for an image URL, which is never spelled as a Page.
 */
export function contentLinkUrl(options: ContentLinkOptions, url: string, kind: ContentUrlKind = 'page'): string {
	if (!url.startsWith('/') || url.startsWith('//')) return url;
	const { basePath, pageFormat } = options;
	const pathname = url.split(/[?#]/u, 1)[0] ?? url;
	const underBasePath = basePath !== '' && (pathname === basePath || pathname.startsWith(`${basePath}/`));
	const rest = underBasePath ? url.slice(basePath.length) : url;
	const sitePath = rest.startsWith('/') ? rest : `/${rest}`;
	const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
	const isPage = kind === 'page' && !FILE_EXTENSION.test(lastSegment);
	if (!isPage) return underBasePath || !basePath ? url : `${basePath}${url}`;
	return `${basePath}${formatPagePath(pageFormat, sitePath)}`;
}

function rewriteUrls(node: Nodes, options: ContentLinkOptions): void {
	if (node.type === 'link' || node.type === 'definition') {
		node.url = contentLinkUrl(options, node.url);
	} else if (node.type === 'image') {
		node.url = contentLinkUrl(options, node.url, 'file');
	} else if ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && node.name) {
		const target = JSX_URL_ATTRIBUTES[node.name];
		for (const attribute of node.attributes) {
			if (
				target &&
				attribute.type === 'mdxJsxAttribute' &&
				attribute.name === target.name &&
				typeof attribute.value === 'string'
			) {
				attribute.value = contentLinkUrl(options, attribute.value, target.kind);
			}
		}
	}
	if ('children' in node) for (const child of node.children) rewriteUrls(child, options);
}

/**
 * Writes the root-relative links and images of an MDX page as the site serves them, by {@link contentLinkUrl}: under
 * the app's `basePath`, and a Page link in the app's `build.pageFormat`.
 *
 * @remarks
 * It rewrites Markdown links, images and link definitions, and the literal `href` of a JSX `<a>` and `src` of a JSX
 * `<img>`. A URL a JSX expression computes, or a component prop, is the code's own, which builds it with
 * `withBasePath(toPagePath())`. The MDX loader of every Integration adds it after the app's remark plugins, so links
 * those plugins add are rewritten too.
 */
export function remarkContentLinks(options: ContentLinkOptions) {
	return (tree: Root): void => {
		rewriteUrls(tree, options);
	};
}
