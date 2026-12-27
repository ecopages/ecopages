import type { PluggableList } from 'unified';
import { remarkSnippetInclude } from './snippet-include';

/**
 * The site's content remark plugins, which change what a page says, so the page, its Markdown twin and its search
 * records all run them: `eco.config.ts` gives `withDocs()` this list, and the route files take it from there.
 *
 * @remarks
 * Build-only: it loads the snippet reader, so only `eco.config.ts` imports it.
 */
export const docsContentRemarkPlugins: PluggableList = [remarkSnippetInclude];
