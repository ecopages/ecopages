import type { Element, ElementContent, Root } from 'hast';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { rehypeTableRegions } from './rehype-table-regions.ts';

function element(tagName: string, children: ElementContent[] = []): Element {
	return { type: 'element', tagName, properties: {}, children };
}

function text(value: string): ElementContent {
	return { type: 'text', value };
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

function regionsOf(children: ElementContent[]): Element[] {
	const found: Element[] = [];
	const visit = (node: Root | Element) => {
		for (const child of node.children) {
			if (child.type !== 'element') continue;
			if (child.properties.role === 'region') found.push(child);
			visit(child);
		}
	};
	visit(unified().use(rehypeTableRegions).runSync({ type: 'root', children }));
	return found;
}

describe('rehypeTableRegions', () => {
	it('puts a table in a region the keyboard reaches, named after the heading above it', () => {
		const options = table('Name', 'Default');

		const [region] = regionsOf([
			element('h2', [text('The '), element('code', [text('mdx')]), text(' options')]),
			options,
		]);

		expect(region).toEqual({
			type: 'element',
			tagName: 'div',
			properties: {
				className: ['docs-table-region'],
				tabIndex: 0,
				role: 'region',
				'aria-label': 'The mdx options',
			},
			children: [options],
		});
	});

	it('numbers the tables under one heading, wherever they are, and names one with no heading above it', () => {
		const regions = regionsOf([
			table('File', 'Covers'),
			element('h2', [text('Options')]),
			table('Name'),
			element('ul', [element('li', [table('Name')])]),
		]);

		expect(regions.map((region) => region.properties['aria-label'])).toEqual(['Table', 'Options', 'Options 2']);
	});
});
