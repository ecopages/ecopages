import type { BlockContent, Blockquote, Code, Paragraph, PhrasingContent, RootContent } from 'mdast';
import type { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx-jsx';
import { toString } from 'mdast-util-to-string';
import { inferCodeLang } from '../mdx/code-lang.ts';

/** Where a component comes from: the module specifier as the page imports it, and the export it names. */
export type ImportIdentity = {
	source: string;
	/** The export name, `default` for a default import. */
	name: string;
};

export type MdxJsxElement = MdxJsxFlowElement | MdxJsxTextElement;

/** What a component rule receives for one element of the page. */
export type ComponentRuleContext = {
	element: MdxJsxElement;
	/**
	 * The props written as literals, such as `variant="info"` or `tabs={[{ label: 'npm', code: 'npm i' }]}`. A prop
	 * whose value needs a runtime, such as a variable or JSX, is absent.
	 */
	props: Readonly<Record<string, unknown>>;
	/** Extracts nodes as the rest of the page is extracted: the element's own children when called without nodes. */
	extract(nodes?: readonly RootContent[]): RootContent[];
	/** The import identity of a child element, or `undefined` for an HTML element or a node that is not one. */
	identityOf(node: RootContent): ImportIdentity | undefined;
};

/** Turns one component into the Markdown nodes that replace it. */
export type ComponentRule = (context: ComponentRuleContext) => RootContent[];

/**
 * Rules keyed by the module specifier a page imports from, then by export name:
 * `{ '@/components/code-tabs': { CodeTabs: codeTabsToMarkdown } }`.
 *
 * @remarks
 * Keys are matched against the specifier as written in the page, so a component imported as `@/components/x` in one
 * page and `../components/x` in another needs both keys.
 */
export type ComponentRules = Readonly<Record<string, Readonly<Record<string, ComponentRule>>>>;

function isTab(value: unknown): value is { label: string; code: string; lang?: string } {
	if (typeof value !== 'object' || value === null) return false;
	const tab = value as Record<string, unknown>;
	return (
		typeof tab.label === 'string' &&
		typeof tab.code === 'string' &&
		(tab.lang === undefined || typeof tab.lang === 'string')
	);
}

/**
 * A code tabs component written with literal tabs, `tabs={[{ label, code, lang? }]}`, becomes one fenced block per
 * tab, in tab order, with the tab label as the fence's `title`.
 *
 * @remarks
 * Tabs that are not literals, or not all inline code, keep the element's text children instead, as an unknown
 * component does.
 */
export const codeTabsToMarkdown: ComponentRule = ({ props, extract }) => {
	const tabs = props.tabs;
	if (!Array.isArray(tabs) || tabs.length === 0 || !tabs.every(isTab)) return extract();
	return tabs.map((tab): Code => ({
		type: 'code',
		lang: inferCodeLang(tab),
		meta: `title=${JSON.stringify(tab.label)}`,
		value: tab.code.replace(/^\n/u, '').replace(/\n$/u, ''),
	}));
};

const PHRASING_TYPES = new Set<string>([
	'text',
	'emphasis',
	'strong',
	'delete',
	'inlineCode',
	'break',
	'link',
	'linkReference',
	'image',
	'imageReference',
	'footnoteReference',
]);

/**
 * Wraps each run of phrasing nodes in a paragraph, so the nodes can stand where Markdown expects blocks: in a
 * blockquote, or in the page where a JSX block stood.
 */
export function toBlocks(nodes: readonly RootContent[]): BlockContent[] {
	const blocks: BlockContent[] = [];
	let run: PhrasingContent[] = [];
	const flush = () => {
		if (run.length > 0) blocks.push({ type: 'paragraph', children: run });
		run = [];
	};
	for (const node of nodes) {
		if (PHRASING_TYPES.has(node.type)) {
			run.push(node as PhrasingContent);
		} else {
			flush();
			blocks.push(node as BlockContent);
		}
	}
	flush();
	return blocks;
}

/**
 * An alert or callout becomes a blockquote. A child component whose export name ends in `Title`, such as
 * `RuiAlertTitle`, becomes its first, bold line.
 */
export const alertToMarkdown: ComponentRule = ({ element, extract, identityOf }) => {
	const children = element.children as RootContent[];
	const titleNode = children.find((child) => identityOf(child)?.name.endsWith('Title'));
	const title = titleNode ? toString(extract([titleNode])).trim() : '';
	const body = extract(children.filter((child) => child !== titleNode));
	const heading: Paragraph[] = title
		? [{ type: 'paragraph', children: [{ type: 'strong', children: [{ type: 'text', value: title }] }] }]
		: [];
	const blockquote: Blockquote = { type: 'blockquote', children: [...heading, ...toBlocks(body)] };
	return [blockquote];
};

/** The rules every extraction starts with; a site's rules for the same module and export replace them. */
export const DEFAULT_COMPONENT_RULES: ComponentRules = {
	'@ecopages/radiant-ui/alert': { RuiAlert: alertToMarkdown },
	'@ecopages/docs-kit/code-tabs': { CodeTabs: codeTabsToMarkdown },
};

/** Merges rule sets module by module, a later set replacing an earlier one's rule for the same export. */
export function mergeComponentRules(...sets: readonly (ComponentRules | undefined)[]): ComponentRules {
	const merged: Record<string, Record<string, ComponentRule>> = {};
	for (const set of sets) {
		for (const [source, rules] of Object.entries(set ?? {})) {
			merged[source] = { ...merged[source], ...rules };
		}
	}
	return merged;
}
