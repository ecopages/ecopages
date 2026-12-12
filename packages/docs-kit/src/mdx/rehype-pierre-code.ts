import type { Element, ElementContent, Root, RootContent } from 'hast';
import type { Plugin } from 'unified';
import { COPY_ICON_SHAPES } from '../components/copy-icons.ts';
import { copyIconHast } from './copy-icons-hast.ts';
import { highlightCode, tokenStyle } from './pierre-highlight.ts';

const LANGUAGE_CLASS = /^language-(.+)$/;
const BACKGROUND_VARIABLE = /^--shiki-(light|dark)-bg:/;
const SHOW_LINE_NUMBERS = /(^|\s)showLineNumbers(\s|$)/;
const TITLE = /(?:^|\s)title=(?:"([^"]*)"|'([^']*)')/;

function isElement(node: Root | RootContent | ElementContent): node is Element {
	return node.type === 'element';
}

function classNames(element: Element): string[] {
	const value = element.properties?.className;
	return Array.isArray(value) ? value.map(String) : [];
}

function textOf(node: Element | ElementContent): string {
	if (node.type === 'text') {
		return node.value;
	}
	return node.type === 'element' ? node.children.map(textOf).join('') : '';
}

function codeOf(pre: Element): Element | undefined {
	const [only] = pre.children.filter(isElement);
	return only?.tagName === 'code' ? only : undefined;
}

function copyIcons(): Element[] {
	return (Object.keys(COPY_ICON_SHAPES) as (keyof typeof COPY_ICON_SHAPES)[]).map((kind) =>
		copyIconHast(kind, COPY_ICON_SHAPES[kind]),
	);
}

/** The text after the language on the opening fence, which remark-rehype keeps on the `code` node's data. */
function metaOf(code: Element): string {
	return (code.data as { meta?: string } | undefined)?.meta ?? '';
}

/** The file name a fence names in its meta, as in ```` ```ts title="eco.config.ts" ````. */
function titleOf(meta: string): string | undefined {
	const match = TITLE.exec(meta);
	const title = match?.[1] ?? match?.[2];
	return title ? title : undefined;
}

function buildFigure(code: Element): Element {
	const meta = metaOf(code);
	const title = titleOf(meta);
	const language = classNames(code)
		.map((name) => LANGUAGE_CLASS.exec(name)?.[1])
		.find(Boolean);
	const source = textOf(code).replace(/\n$/, '');
	const { lines, rootStyle } = highlightCode(source, language);
	const backgrounds = rootStyle.split(';').filter((declaration) => BACKGROUND_VARIABLE.test(declaration.trim()));

	const lineSpans: ElementContent[] = lines.flatMap((line, index): ElementContent[] => {
		const span: Element = {
			type: 'element',
			tagName: 'span',
			properties: { 'data-line': '' },
			children: line.map((token): Element => ({
				type: 'element',
				tagName: 'span',
				properties: { style: tokenStyle(token) },
				children: [{ type: 'text', value: token.content }],
			})),
		};
		return index === lines.length - 1 ? [span] : [span, { type: 'text', value: '\n' }];
	});

	return {
		type: 'element',
		tagName: 'figure',
		properties: {
			'data-rehype-pretty-code-figure': '',
			...(SHOW_LINE_NUMBERS.test(meta) ? { 'data-line-numbers': '' } : {}),
			style: [...backgrounds, `--line-digits:${String(lines.length).length}`].join(';'),
		},
		children: [
			...(title
				? [
						{
							type: 'element',
							tagName: 'figcaption',
							properties: { 'data-rehype-pretty-code-title': '' },
							children: [{ type: 'text', value: title }],
						} satisfies Element,
					]
				: []),
			{
				type: 'element',
				tagName: 'pre',
				properties: { style: rootStyle, tabIndex: 0 },
				children: [
					{
						type: 'element',
						tagName: 'code',
						properties: { 'data-language': language },
						children: lineSpans,
					},
				],
			},
			{
				type: 'element',
				tagName: 'button',
				properties: {
					type: 'button',
					title: 'Copy code',
					'aria-label': 'Copy code',
					'data-copy-button': '',
					'data-rehype-pretty-copy': source,
				},
				children: copyIcons(),
			},
		],
	};
}

/**
 * @remarks
 * Recurses into every node that has children, not only elements, because a fence written inside an MDX component
 * sits under an `mdxJsxFlowElement`, which is not a hast element.
 */
function visit(node: Root | RootContent | ElementContent): void {
	if (!('children' in node)) {
		return;
	}
	const children: (RootContent | ElementContent)[] = node.children;
	children.forEach((child, index) => {
		const code = isElement(child) && child.tagName === 'pre' ? codeOf(child) : undefined;
		if (code) {
			children[index] = buildFigure(code);
			return;
		}
		visit(child);
	});
}

/**
 * Highlights every fenced code block with Pierre and gives it the figure, line and copy-button markup the docs
 * stylesheet and the base layout's copy script expect.
 *
 * @remarks
 * The figure carries the `--shiki-*-bg` variables so the copy control, which sits beside the scrolling `pre` and
 * not inside it, can match the code background. The copy button holds the exact source (without the fence's final
 * newline) in `data-rehype-pretty-copy` and two icons, copy and check, that `copy-button.css` swaps in the copied state;
 * clipboard handling lives in the base layout script. Lines are marked with `data-line`, which the stylesheet
 * selects alongside `.line`, because the MDX-to-JSX pass drops the class of an element it did not write. A fence with no
 * language, or one Pierre has no grammar for, is rendered as unhighlighted text. A fence whose meta holds
 * `showLineNumbers` gets `data-line-numbers` on its figure, which the stylesheet turns into a gutter, and one whose
 * meta names a file, `title="eco.config.ts"`, gets a `figcaption` with `data-rehype-pretty-code-title` above its
 * `pre`, which the stylesheet draws as the block's file bar. Extraction reads the fence meta from the source, so the
 * Markdown twin keeps `title="..."` on the fence.
 */
export const rehypePierreCode: Plugin<[], Root> = () => (tree) => {
	visit(tree);
};
