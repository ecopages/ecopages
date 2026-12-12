import type { Element, ElementContent, Root } from 'hast';
import { unified } from 'unified';
import { expect, test } from 'vitest';
import { rehypeHeadingIds, slugifyHeadingText } from './index.ts';

function heading(tagName: string, children: ElementContent[], id?: string): Element {
	return { type: 'element', tagName, properties: id ? { id } : {}, children };
}

function text(value: string): ElementContent {
	return { type: 'text', value };
}

function idsOf(tree: Root): Array<string | undefined> {
	return tree.children.map((node) =>
		node.type === 'element' ? (node.properties?.id as string | undefined) : undefined,
	);
}

test('ids section headings from their text, including inline code, and dedupes repeats', () => {
	const tree: Root = {
		type: 'root',
		children: [
			heading('h1', [text('Page title')]),
			heading('h2', [text('HTML Pages')]),
			heading('h2', [text('  Stylesheets, scripts, and other assets ')]),
			heading('h3', [text('!!!')]),
			heading('h3', [{ type: 'element', tagName: 'code', properties: {}, children: [text('html.tsx')] }]),
			heading('h3', [text('Examples')]),
			heading('h3', [text('Examples')]),
			heading('h2', [text('Kept')], 'custom-id'),
			heading('h2', [text('custom id')]),
		],
	};

	const result = unified().use(rehypeHeadingIds).runSync(tree);

	expect(idsOf(result)).toEqual([
		undefined,
		'html-pages',
		'stylesheets-scripts-and-other-assets',
		'section',
		'htmltsx',
		'examples',
		'examples-2',
		'custom-id',
		'custom-id-2',
	]);
});

test('gives TOC headings their ids before deeper headings with the same text', () => {
	const tree: Root = {
		type: 'root',
		children: [heading('h4', [text('Options')]), heading('h2', [text('Options')])],
	};

	const result = unified().use(rehypeHeadingIds).runSync(tree);

	expect(idsOf(result)).toEqual(['options-2', 'options']);
});

test('slugifyHeadingText gives the id the plugin gives a first, non-empty heading', () => {
	expect(slugifyHeadingText('  Stylesheets, scripts, and other assets ')).toBe(
		'stylesheets-scripts-and-other-assets',
	);
	expect(slugifyHeadingText('`html.tsx` and  MDX')).toBe('htmltsx-and-mdx');
	expect(slugifyHeadingText('!!!')).toBe('');

	const title = 'Options & defaults';
	const tree: Root = { type: 'root', children: [heading('h2', [text(title)])] };
	const result = unified().use(rehypeHeadingIds).runSync(tree);

	expect(idsOf(result)).toEqual([slugifyHeadingText(title)]);
});
