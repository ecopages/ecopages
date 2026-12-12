import type { Nodes, Root } from 'mdast';

/** The JSX elements whose literal URL attribute a root-relative link is read from, by element name. */
const JSX_URL_ATTRIBUTES: Readonly<Record<string, string>> = { a: 'href', img: 'src' };

/**
 * The URL a page links under `basePath`: a root-relative `url` outside `basePath` gets the prefix, and any other URL
 * is returned as written.
 *
 * @remarks
 * Content is written in Site Paths, as routes are, so `/llms.txt` means the site's `llms.txt` wherever the site is
 * served. A URL that already lies under `basePath`, by whole segments, keeps its form, so content written for the
 * served address does not get the prefix twice. An absolute or protocol-relative URL, a relative path and a
 * fragment-only link are not Site Paths and stay as written.
 *
 * @param basePath - A normalized Base Path, `''` or `/seg[/seg]`.
 */
export function contentUrlUnderBasePath(basePath: string, url: string): string {
	if (!basePath || !url.startsWith('/') || url.startsWith('//')) return url;
	const pathname = url.split(/[?#]/u, 1)[0] ?? url;
	if (pathname === basePath || pathname.startsWith(`${basePath}/`)) return url;
	return `${basePath}${url}`;
}

function rewriteUrls(node: Nodes, basePath: string): void {
	if (node.type === 'link' || node.type === 'image' || node.type === 'definition') {
		node.url = contentUrlUnderBasePath(basePath, node.url);
	} else if ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && node.name) {
		const name = JSX_URL_ATTRIBUTES[node.name];
		for (const attribute of node.attributes) {
			if (
				attribute.type === 'mdxJsxAttribute' &&
				attribute.name === name &&
				typeof attribute.value === 'string'
			) {
				attribute.value = contentUrlUnderBasePath(basePath, attribute.value);
			}
		}
	}
	if ('children' in node) for (const child of node.children) rewriteUrls(child, basePath);
}

/**
 * Puts the root-relative links and images of an MDX page under the app's `basePath`, by {@link contentUrlUnderBasePath}.
 *
 * @remarks
 * It rewrites Markdown links, images and link definitions, and the literal `href` of a JSX `<a>` and `src` of a JSX
 * `<img>`. A URL a JSX expression computes is the code's own, which builds it with `withBasePath()`. The MDX loader of
 * every Integration adds it after the app's remark plugins, so links those plugins add get the prefix too.
 */
export function remarkBasePathLinks(options: { basePath: string }) {
	return (tree: Root): void => {
		if (options.basePath) rewriteUrls(tree, options.basePath);
	};
}
