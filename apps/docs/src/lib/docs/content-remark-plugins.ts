import type { PluggableList } from 'unified';
import { remarkSnippetInclude } from './snippet-include';

/**
 * The site's content remark plugins, which change what a page says, so the page, its Markdown twin and its search
 * records all run them: `docsMdx()`, `markdownTwinFile()` and `searchIndexFile()` take this list.
 *
 * @remarks
 * Build-only: it loads the snippet reader, so only `eco.config.ts` and Generated Files import it.
 */
export const docsContentRemarkPlugins: PluggableList = [remarkSnippetInclude];
