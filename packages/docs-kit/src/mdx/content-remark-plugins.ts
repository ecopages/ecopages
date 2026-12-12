import { withContentMdxPlugins } from '@ecopages/content-processor/mdx';
import remarkGfm from 'remark-gfm';
import type { PluggableList } from 'unified';

/**
 * The remark plugins that change what a page says, in the order a page compiles with them: frontmatter, GFM, then
 * the site's own.
 *
 * @remarks
 * Compilation (`docsMdx`) and extraction (`markdownTwinFile`) both run them, so the Markdown twin reads what the HTML
 * page shows.
 */
export function contentRemarkPlugins(remarkPlugins: PluggableList = []): PluggableList {
	return withContentMdxPlugins({ remarkPlugins: [remarkGfm, ...remarkPlugins] }).remarkPlugins;
}
