import type { PluggableList } from 'unified';
import type { Docs } from '../config/define-docs.ts';
import { contentRemarkPlugins } from './content-remark-plugins.ts';
import { rehypeHeadingAnchors } from './rehype-heading-anchors.ts';
import { rehypeHeadingIds } from './rehype-heading-ids.ts';
import { rehypePierreCode } from './rehype-pierre-code.ts';
import { rehypeTableScroll } from './rehype-table-scroll.ts';
import { remarkMermaid } from './remark-mermaid.ts';

/** The MDX options a site passes to its Integration, `ecopagesJsxPlugin({ mdx: docsMdx(docs) })`. */
export type DocsMdxOptions = {
	remarkPlugins: PluggableList;
	rehypePlugins: PluggableList;
};

/** The site's own plugins, added after the kit's. */
export type DocsMdxPlugins = {
	/**
	 * Plugins that change what a page says, such as an include. Extraction runs them too: the route files take the list
	 * from `withDocs()`.
	 */
	remarkPlugins?: PluggableList;
	/** Plugins that only change how a page looks; extraction skips them. */
	presentationRemarkPlugins?: PluggableList;
	rehypePlugins?: PluggableList;
};

/**
 * The MDX preset of a docs site.
 *
 * @remarks
 * Plugin order is fixed. Remark: frontmatter, GFM, the site's `remarkPlugins`, then presentation plugins (Mermaid
 * when the feature is on, then the site's `presentationRemarkPlugins`). Rehype: heading ids, heading anchors (unless
 * `features.headingAnchors` is `false`), Pierre code, tables that scroll, then the site's `rehypePlugins`. Heading ids run
 * first, so every later plugin and the extraction see the same ids.
 *
 * Build-only: it loads the MDX tooling, so only `eco.config.ts` and the modules it imports call it.
 */
export function docsMdx(docs: Docs, plugins: DocsMdxPlugins = {}): DocsMdxOptions {
	return {
		remarkPlugins: [
			...contentRemarkPlugins(plugins.remarkPlugins),
			...(docs.features.mermaid ? [remarkMermaid] : []),
			...(plugins.presentationRemarkPlugins ?? []),
		],
		rehypePlugins: [
			rehypeHeadingIds,
			...(docs.features.headingAnchors === false ? [] : [rehypeHeadingAnchors]),
			rehypePierreCode,
			rehypeTableScroll,
			...(plugins.rehypePlugins ?? []),
		],
	};
}
