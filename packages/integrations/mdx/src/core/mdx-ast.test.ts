import type { Element } from 'hast';
import type { Heading, Root } from 'mdast';
import { describe, expect, test } from 'vitest';
import { mdxAstToHast, parseMdxAst } from './mdx-ast.ts';

const source = `import { Note } from './note';

# Title

<Note kind="tip">Read **this**.</Note>

## Usage
`;

describe('parseMdxAst', () => {
	test('keeps ESM and JSX as MDX nodes and runs the remark plugins in order, with the file path', async () => {
		const seen: string[] = [];
		const tree = await parseMdxAst(source, {
			filePath: '/docs/intro.mdx',
			remarkPlugins: [
				() => (_tree: Root, file: { path?: string }) => void seen.push(`first:${file.path}`),
				() => () => void seen.push('second'),
			],
		});

		expect(tree.children.map((node) => node.type)).toEqual(['mdxjsEsm', 'heading', 'mdxJsxFlowElement', 'heading']);
		expect(seen).toEqual(['first:/docs/intro.mdx', 'second']);
	});

	test('keeps a paragraph whose expressions a non-breaking space separates, as the MDX compiler does', async () => {
		const tree = await parseMdxAst("{'Hello'}&nbsp;{'world'}\n\n{'alone'} {'together'}\n");

		expect(tree.children.map((node) => node.type)).toEqual(['paragraph', 'mdxFlowExpression', 'mdxFlowExpression']);
	});

	test('unwraps across a form feed or a vertical tab and keeps the form feed, as the MDX compiler does', async () => {
		const formFeed = await parseMdxAst("{'Hello'}&#12;{'world'}\n");
		const verticalTab = await parseMdxAst("{'Hello'}\v{'world'}\n");

		expect(formFeed.children.map((node) => node.type)).toEqual(['mdxFlowExpression', 'text', 'mdxFlowExpression']);
		expect(verticalTab.children.map((node) => node.type)).toEqual([
			'mdxFlowExpression',
			'text',
			'mdxFlowExpression',
		]);
	});
});

describe('mdxAstToHast', () => {
	test('passes MDX nodes through and keeps each element at the position of its mdast node', async () => {
		const tree = await parseMdxAst(source);
		const usage = tree.children[3] as Heading;
		const hast = mdxAstToHast(tree);
		const h2 = hast.children.find((node): node is Element => node.type === 'element' && node.tagName === 'h2');

		expect(hast.children.some((node) => node.type === 'mdxJsxFlowElement')).toBe(true);
		expect(h2?.position?.start.offset).toBe(usage.position?.start.offset);
	});
});
