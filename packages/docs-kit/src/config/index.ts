export { defineDocs, type Docs } from './define-docs.ts';
export {
	createDocsFrontmatterSchema,
	docsFrontmatterSchema,
	withDocsFrontmatter,
	type DocsFrontmatter,
} from './frontmatter.ts';
export {
	DEFAULT_DOCS_BADGES,
	DOCS_SEARCH_DEFAULTS,
	validateDocsOptions,
	type DefineDocsOptions,
	type DocsBadge,
	type DocsBadgeTone,
	type DocsCollectionOptions,
	type DocsColorSchemeOptions,
	type DocsEntry,
	type DocsFavicon,
	type DocsFeatures,
	type DocsHeaderLink,
	type DocsLogo,
	type DocsSearchOptions,
	type DocsSection,
	type DocsSections,
	type DocsSite,
	type DocsSocialIcon,
	type DocsSocialLink,
	type LlmsTxtLink,
	type LlmsTxtOptions,
	type ResolvedDocsFeatures,
} from './options.ts';
export { DOCS_ROOT, type DocsUrlEntry, type DocsUrls } from './urls.ts';
export {
	alertToMarkdown,
	codeTabsToMarkdown,
	DEFAULT_COMPONENT_RULES,
	mergeComponentRules,
	type ComponentRule,
	type ComponentRuleContext,
	type ComponentRules,
	type ImportIdentity,
	type MdxJsxElement,
} from '../extract/component-rules.ts';
