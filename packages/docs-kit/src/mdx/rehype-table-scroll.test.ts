import type { Element, ElementContent, Parents } from 'hast';
import type { MdxJsxFlowElementHast } from 'mdast-util-mdx-jsx';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { rehypeTableScroll } from './rehype-table-scroll.ts';

function element(tagName: string, children: ElementContent[] = []): Element {
	return { type: 'element', tagName, properties: {}, children };
}

function text(value: string): ElementContent {
	return { type: 'text', value };
}

function component(name: string, children: MdxJsxFlowElementHast['children']): MdxJsxFlowElementHast {
	return { type: 'mdxJsxFlowElement', name, attributes: [], children };
}

function table(...columns: string[]): Element {
	return element('table', [
		element('thead', [
			element(
				'tr',
				columns.map((column) => element('th', [text(column)])),
			),
		]),
	]);
}

function groupsOf(children: ElementContent[]): Element[] {
	const found: Element[] = [];
	const visit = (node: Parents) => {
		for (const child of node.children) {
			if (!('children' in child)) continue;
			if (child.type === 'element' && child.properties.role === 'group') found.push(child);
			visit(child);
		}
	};
	visit(unified().use(rehypeTableScroll).runSync({ type: 'root', children }));
	return found;
}

describe('rehypeTableScroll', () => {
	it('puts a table in a group the keyboard reaches, named after the heading above it', () => {
		const options = table('Name', 'Default');

		const [group] = groupsOf([
			element('h2', [text('The '), element('code', [text('mdx')]), text(' options')]),
			options,
		]);

		expect(group).toEqual({
			type: 'element',
			tagName: 'div',
			properties: {
				className: ['docs-table-scroll'],
				tabIndex: 0,
				role: 'group',
				'aria-label': 'The mdx options',
			},
			children: [options],
		});
	});

	it('numbers the tables under one heading, wherever they are, and names one with no heading above it', () => {
		const groups = groupsOf([
			table('File', 'Covers'),
			element('h2', [text('Options')]),
			table('Name'),
			element('ul', [element('li', [table('Name')])]),
		]);

		expect(groups.map((group) => group.properties['aria-label'])).toEqual(['Table', 'Options', 'Options 2']);
	});

	it('finds a table inside a component and inside its HTML, and leaves a table written as JSX', () => {
		const groups = groupsOf([
			element('h2', [text('Setup')]),
			component('Tab', [table('Name')]),
			component('details', [element('blockquote', [table('Name')])]),
			component('table', [text('its own')]),
		]);

		expect(groups.map((group) => group.properties['aria-label'])).toEqual(['Setup', 'Setup 2']);
	});

	it('names a table under a heading without text after neither that heading nor the one before', () => {
		const groups = groupsOf([element('h2', [text('Options')]), element('h3'), table('Name')]);

		expect(groups.map((group) => group.properties['aria-label'])).toEqual(['Table']);
	});
});
