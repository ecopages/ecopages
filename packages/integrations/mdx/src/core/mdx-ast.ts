import type { Root as HastRoot } from 'hast';
import type { Nodes as MdastNodes, Paragraph, Root as MdastRoot, RootContent as MdastContent } from 'mdast';
import { toHast, type Options } from 'mdast-util-to-hast';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified, type PluggableList } from 'unified';
import { VFile } from 'vfile';

/** The node types `remark-mdx` adds, which pass from mdast to hast untouched, as the MDX compiler passes them. */
const MDX_NODE_TYPES: Options['passThrough'] = [
	'mdxFlowExpression',
	'mdxJsxFlowElement',
	'mdxJsxTextElement',
	'mdxTextExpression',
	'mdxjsEsm',
];

/**
 * The text the MDX compiler counts as blank between JSX when it decides a paragraph holds only JSX: HTML whitespace
 * and the vertical tab, as `collapse-white-space`'s `html` style matches.
 */
const BLANK_BETWEEN_JSX = /[\t\n\v\f\r ]/g;

/** The blank text the MDX compiler drops when it unwraps such a paragraph; any other blank text stays, as a text node. */
const DROPPED_BETWEEN_JSX = /^[\t\r\n ]+$/;

/**
 * Whether a paragraph holds only JSX elements and expressions, with at most blank text between them, as in
 * `<Note>Read this.</Note>` alone on a line.
 *
 * @remarks
 * Blank as the compiler means it ({@link BLANK_BETWEEN_JSX}), not as `String.prototype.trim()` does: a non-breaking
 * space between two expressions is content, so the compiler keeps that paragraph, and so must this.
 */
function isJsxOnlyParagraph(node: MdastContent): node is Paragraph {
	if (node.type !== 'paragraph') return false;
	let jsx = false;
	for (const child of node.children) {
		if (child.type === 'mdxJsxTextElement' || child.type === 'mdxTextExpression') jsx = true;
		else if (child.type !== 'text' || child.value.replace(BLANK_BETWEEN_JSX, '') !== '') return false;
	}
	return jsx;
}

/**
 * Replaces each JSX-only paragraph with its JSX, as flow elements and expressions, the way the MDX compiler's own
 * `remarkMarkAndUnravel` step does before the user's remark plugins run.
 *
 * @remarks
 * `@mdx-js/mdx` does not export that step. Without it `<Note>...</Note>` alone on a line stays a paragraph wrapping a
 * text element, so a reader would see a structure the page does not render.
 */
function unravelJsxParagraphs(node: MdastNodes): void {
	if (!('children' in node)) return;
	const children: MdastContent[] = [];
	for (const child of node.children as MdastContent[]) {
		if (isJsxOnlyParagraph(child)) {
			for (const inner of child.children) {
				if (inner.type === 'mdxJsxTextElement')
					children.push({ ...inner, type: 'mdxJsxFlowElement' } as MdastContent);
				else if (inner.type === 'mdxTextExpression') children.push({ ...inner, type: 'mdxFlowExpression' });
				else if (inner.type !== 'text' || !DROPPED_BETWEEN_JSX.test(inner.value)) children.push(inner);
			}
		} else {
			children.push(child);
		}
	}
	(node as { children: MdastContent[] }).children = children;
	for (const child of children) unravelJsxParagraphs(child);
}

export type ParseMdxAstOptions = {
	/** The path of the source, which remark plugins read from the file, for example to name it in an error. */
	filePath?: string;
	/** The remark plugins the page compiles with, in the same order, so the tree they leave is the one it renders. */
	remarkPlugins?: PluggableList;
};

/**
 * Parses an MDX source into the mdast its remark plugins leave, without compiling it.
 *
 * @remarks
 * Runs the remark stage of `@mdx-js/mdx`: `remark-parse`, `remark-mdx`, the compiler's unravelling of JSX-only
 * paragraphs (see {@link unravelJsxParagraphs}), then `remarkPlugins`. A reader such as an extractor sees the
 * headings, code and JSX elements the page renders from. Rehype and recma plugins never run, so the cost is one
 * parse, not a compile.
 */
export async function parseMdxAst(source: string, options: ParseMdxAstOptions = {}): Promise<MdastRoot> {
	const file = new VFile({ path: options.filePath, value: source });
	const processor = unified()
		.use(remarkParse)
		.use(remarkMdx)
		.use(() => unravelJsxParagraphs)
		.use(options.remarkPlugins ?? []);
	return (await processor.run(processor.parse(file), file)) as MdastRoot;
}

/**
 * Converts mdast to hast the way the MDX compiler does before its rehype plugins run: raw HTML kept and the MDX
 * node types passed through.
 *
 * @remarks
 * Each element keeps the `position` of the mdast node it came from, so a rehype plugin's result, such as a heading
 * id, maps back to the mdast node.
 */
export function mdxAstToHast(tree: MdastRoot): HastRoot {
	return toHast(tree, { allowDangerousHtml: true, passThrough: MDX_NODE_TYPES }) as HastRoot;
}
