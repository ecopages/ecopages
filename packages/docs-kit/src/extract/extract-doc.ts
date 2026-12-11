import type { Element, Root as HastRoot, RootContent as HastContent } from 'hast';
import type { Heading, Root, RootContent, Text } from 'mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import type { MdxjsEsm } from 'mdast-util-mdxjs-esm';
import { toMarkdown } from 'mdast-util-to-markdown';
import { toString } from 'mdast-util-to-string';
import { remarkFrontmatter } from '@ecopages/content-processor/mdx';
import { mdxAstToHast, parseMdxAst } from '@ecopages/mdx/core/ast';
import { unified, type PluggableList } from 'unified';
import { rehypeHeadingIds } from '../mdx/rehype-heading-ids.ts';
import {
	DEFAULT_COMPONENT_RULES,
	mergeComponentRules,
	toBlocks,
	type ComponentRules,
	type ImportIdentity,
	type MdxJsxElement,
} from './component-rules.ts';
import { evaluateStaticExpression, NOT_STATIC } from './static-value.ts';

/** One part of a page a search result can link to. */
export type ExtractedSection = {
	/**
	 * The heading's id in the rendered HTML, so `<page>#<id>` lands on it. The text before the first `h2`, when
	 * there is any, is a section with id `''` and depth 1, headed by the page title.
	 */
	id: string;
	depth: 1 | 2 | 3;
	heading: string;
	/** The section's plain text, up to the next `h2` or `h3`, deeper headings included. */
	text: string;
};

/** A docs page as text: what its Markdown twin serves and what a search index reads. */
export type ExtractedDoc = {
	slug: string;
	title: string;
	description?: string;
	/** The page as Markdown, without imports or JSX, headed by its title and description. */
	markdown: string;
	sections: ExtractedSection[];
};

export type ExtractDocInput = {
	entry: { slug: string; title: string; description?: string };
	/** The MDX source, frontmatter included. */
	source: string;
	/** The source path, which remark plugins may read. */
	filePath?: string;
	/**
	 * The remark plugins that change what the page says, in the order the page compiles with them, such as GFM and
	 * includes. Plugins that only change how it looks, such as diagram rendering, stay out. The YAML frontmatter is
	 * parsed whether or not the list has `remark-frontmatter`, so it never becomes page content.
	 */
	remarkPlugins?: PluggableList;
	/** Rules for the page's components, merged over {@link DEFAULT_COMPONENT_RULES}. */
	components?: ComponentRules;
};

type JsxNode = Extract<RootContent, MdxJsxElement>;

type HeadingIdOf = (heading: Heading) => string | undefined;

function isJsxElement(node: RootContent): node is JsxNode {
	return node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';
}

/** Maps each local name the page imports to the module and export it names. */
function collectImports(tree: Root): Map<string, ImportIdentity> {
	const imports = new Map<string, ImportIdentity>();
	for (const node of tree.children) {
		if (node.type !== 'mdxjsEsm') continue;
		for (const statement of (node as MdxjsEsm).data?.estree?.body ?? []) {
			if (statement.type !== 'ImportDeclaration' || typeof statement.source.value !== 'string') continue;
			for (const specifier of statement.specifiers) {
				const name =
					specifier.type === 'ImportDefaultSpecifier'
						? 'default'
						: specifier.type === 'ImportNamespaceSpecifier'
							? '*'
							: specifier.imported.type === 'Identifier'
								? specifier.imported.name
								: String(specifier.imported.value);
				imports.set(specifier.local.name, { source: statement.source.value, name });
			}
		}
	}
	return imports;
}

function resolveIdentity(elementName: string | null, imports: Map<string, ImportIdentity>): ImportIdentity | undefined {
	if (!elementName) return undefined;
	const [local, ...members] = elementName.split('.');
	const binding = imports.get(local!);
	if (!binding || members.length === 0) return members.length === 0 ? binding : undefined;
	return binding.name === '*' && members.length === 1 ? { source: binding.source, name: members[0]! } : undefined;
}

function readProps(element: MdxJsxElement): Record<string, unknown> {
	const props: Record<string, unknown> = {};
	for (const attribute of element.attributes) {
		if (attribute.type !== 'mdxJsxAttribute') continue;
		const { value } = attribute;
		const evaluated =
			value === null || value === undefined
				? true
				: typeof value === 'string'
					? value
					: evaluateStaticExpression(value.data?.estree);
		if (evaluated !== NOT_STATIC) props[attribute.name] = evaluated;
	}
	return props;
}

/** The hast property that pairs a rendered heading with its mdast heading. */
const HEADING_KEY = 'dataExtractHeading';

/**
 * Looks up the id `rehypeHeadingIds` gives an mdast heading of the page.
 *
 * @remarks
 * The ids come from running the same plugin over the hast the MDX compiler builds from this tree, so they match the
 * rendered page: explicit ids are kept, duplicates get the same suffixes, and a heading inside a JSX element, which
 * the plugin does not reach, gets none. Each mdast heading is numbered in `data.hProperties`, which the conversion
 * copies onto its hast heading, and so does any copy of the mdast heading the extraction makes. Positions would not
 * pair them: a remark plugin may add headings with no position, or with offsets from another file.
 */
function headingIds(tree: Root): HeadingIdOf {
	let count = 0;
	const number = (node: Root | RootContent) => {
		if (node.type === 'heading') {
			node.data = { ...node.data, hProperties: { ...node.data?.hProperties, [HEADING_KEY]: String(count++) } };
		}
		if ('children' in node) for (const child of node.children) number(child);
	};
	number(tree);

	const hast = mdxAstToHast(tree);
	unified().use(rehypeHeadingIds).runSync(hast);

	const idsByKey = new Map<string, string>();
	const visit = (node: HastRoot | Element) => {
		for (const child of node.children as HastContent[]) {
			if (child.type !== 'element') continue;
			const { id, [HEADING_KEY]: key } = child.properties;
			if (typeof id === 'string' && typeof key === 'string') idsByKey.set(key, id);
			visit(child);
		}
	};
	visit(hast);

	return (heading) => {
		const key = heading.data?.hProperties?.[HEADING_KEY];
		return typeof key === 'string' ? idsByKey.get(key) : undefined;
	};
}

/** Node types that never reach Markdown: module code and frontmatter. */
const DROPPED_TYPES = new Set<string>(['mdxjsEsm', 'yaml', 'toml']);

/** An HTML `code` element written in a paragraph stays inline code when it holds only text. */
function toInlineCode(nodes: RootContent[]): RootContent[] {
	if (!nodes.every((node): node is Text => node.type === 'text')) return nodes;
	return [{ type: 'inlineCode', value: nodes.map((node) => node.value).join('') }];
}

/**
 * @remarks
 * A JSX block's children are phrasing when the block is written on one line, such as `<Callout>Hi.</Callout>`, so
 * what a JSX block becomes is wrapped back into paragraphs. A phrasing node left among blocks would make
 * `toMarkdown` write the whole parent as one run of text, and would split the block's text into lines.
 */
function createTransformer(imports: Map<string, ImportIdentity>, rules: ComponentRules) {
	const identityOf = (node: RootContent) => (isJsxElement(node) ? resolveIdentity(node.name, imports) : undefined);

	const extractElement = (element: JsxNode): RootContent[] => {
		const identity = identityOf(element);
		const rule = identity && rules[identity.source]?.[identity.name];
		const children = element.children as RootContent[];
		const extracted = rule
			? rule({ element, props: readProps(element), extract: (subset = children) => extract(subset), identityOf })
			: extract(children);
		if (element.type === 'mdxJsxFlowElement') return toBlocks(extracted);
		return !rule && element.name === 'code' ? toInlineCode(extracted) : extracted;
	};

	const extract = (nodes: readonly RootContent[]): RootContent[] =>
		nodes.flatMap((node): RootContent[] => {
			if (DROPPED_TYPES.has(node.type)) return [];
			if (node.type === 'mdxFlowExpression' || node.type === 'mdxTextExpression') {
				const value = evaluateStaticExpression(node.data?.estree);
				if (typeof value !== 'string' && typeof value !== 'number') return [];
				const text = { type: 'text' as const, value: String(value) };
				return node.type === 'mdxFlowExpression' ? [{ type: 'paragraph', children: [text] }] : [text];
			}
			if (isJsxElement(node)) return extractElement(node);
			if ('children' in node) {
				return [{ ...node, children: extract(node.children as RootContent[]) } as RootContent];
			}
			return [node];
		});

	return extract;
}

/** Container nodes whose children are read one by one; any other node contributes its text whole. */
const CONTAINER_TYPES = new Set<string>(['blockquote', 'list', 'listItem', 'table', 'tableRow', 'footnoteDefinition']);
const TEXTLESS_TYPES = new Set<string>(['html', 'definition', 'thematicBreak']);

function collectSections(body: readonly RootContent[], idOf: HeadingIdOf, title: string) {
	const sections: ExtractedSection[] = [];
	let current: ExtractedSection & { parts: string[] } = { id: '', depth: 1, heading: title, text: '', parts: [] };
	const close = () => {
		const text = current.parts.join('\n').trim();
		if (current.id !== '' || text !== '')
			sections.push({ id: current.id, depth: current.depth, heading: current.heading, text });
	};

	const visit = (node: RootContent) => {
		if (node.type === 'heading') {
			const id = idOf(node);
			if (id && (node.depth === 2 || node.depth === 3)) {
				close();
				current = { id, depth: node.depth, heading: toString(node), text: '', parts: [] };
				return;
			}
			if (node.depth !== 1) current.parts.push(toString(node));
			return;
		}
		if (CONTAINER_TYPES.has(node.type) && 'children' in node) {
			for (const child of node.children as RootContent[]) visit(child);
			return;
		}
		if (TEXTLESS_TYPES.has(node.type)) return;
		const text = toString(node).trim();
		if (text) current.parts.push(text);
	};

	for (const node of body) visit(node);
	close();
	return sections;
}

/**
 * Turns a docs page's MDX into Markdown and sections.
 *
 * @remarks
 * Reads the MDX AST after the content remark plugins, never the rendered HTML: imports and exports are dropped, a
 * component with a rule becomes what its rule returns, any other component keeps its children, and an expression
 * keeps its value only when it is a literal string or number. Section ids are the ids the rendered page gives its
 * headings (see {@link headingIds}), and section text comes from the extracted Markdown, so a code tab's code is
 * searchable and an import is not.
 */
export async function extractDoc({
	entry,
	source,
	filePath,
	remarkPlugins,
	components,
}: ExtractDocInput): Promise<ExtractedDoc> {
	const tree = await parseMdxAst(source, { filePath, remarkPlugins: [remarkFrontmatter, ...(remarkPlugins ?? [])] });
	const ids = headingIds(tree);
	const extract = createTransformer(collectImports(tree), mergeComponentRules(DEFAULT_COMPONENT_RULES, components));
	const body = extract(tree.children);

	const [first, ...rest] = body;
	const titleHeading: Heading =
		first?.type === 'heading' && first.depth === 1
			? first
			: { type: 'heading', depth: 1, children: [{ type: 'text', value: entry.title }] };
	const afterTitle = titleHeading === first ? rest : body;
	const description: RootContent[] = entry.description
		? [
				{
					type: 'blockquote',
					children: [{ type: 'paragraph', children: [{ type: 'text', value: entry.description }] }],
				},
			]
		: [];

	const markdown = toMarkdown(
		{ type: 'root', children: [titleHeading, ...description, ...afterTitle] },
		{ extensions: [gfmToMarkdown()], bullet: '-', fences: true, listItemIndent: 'one', rule: '-' },
	);

	return {
		slug: entry.slug,
		title: entry.title,
		...(entry.description === undefined ? {} : { description: entry.description }),
		markdown,
		sections: collectSections(body, ids, entry.title),
	};
}
