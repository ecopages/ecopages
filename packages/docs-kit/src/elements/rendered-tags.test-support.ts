/**
 * Every custom element a docs page renders: the docs layout with search, Copy for LLM and code tabs.
 *
 * @remarks
 * `elements.test.ts` checks the layout renders these and no other, on the server, and `elements.test.browser.ts`
 * that `@ecopages/docs-kit/elements` and `@ecopages/docs-kit/search/docs-search` define each one, since the browser
 * test cannot load the kit's server modules.
 */
export const DOCS_PAGE_TAGS = [
	'docs-copy-for-llm',
	'docs-search',
	'docs-theme-toggle',
	'radiant-code-tabs',
	'rui-breadcrumb',
	'rui-command-palette',
	'rui-sidebar',
	'rui-sidebar-trigger',
	'rui-toc',
] as const;
