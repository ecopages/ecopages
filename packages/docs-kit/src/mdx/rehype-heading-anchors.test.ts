import type { Element, ElementContent, Root } from 'hast';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { rehypeHeadingAnchors } from './rehype-heading-anchors.ts';
import { rehypeHeadingIds } from './rehype-heading-ids.ts';

function element(tagName: string, children: ElementContent[], properties: Element['properties'] = {}): Element {
	return { type: 'element', tagName, properties, children };
}

function text(value: string): ElementContent {
	return { type: 'text', value };
}

function anchorOf(node: Root['children'][number]): Element | undefined {
	if (node.type !== 'element') return undefined;
	return node.children.find((child): child is Element => child.type === 'element' && child.tagName === 'a');
}

function textOf(node: ElementContent | Element): string {
	if (node.type === 'text') return node.value;
	if ('children' in node) return node.children.map(textOf).join('');
	return '';
}

describe('rehypeHeadingAnchors', () => {
	it('appends a labelled link to its own id to each section heading with an id', () => {
		const tree: Root = {
			type: 'root',
			children: [
				element('h2', [text('Where the '), element('code', [text('types')]), text(' come from')], {
					id: 'where-the-types-come-from',
				}),
				element('h5', [text('Deep')], { id: 'deep' }),
			],
		};

		const result = unified().use(rehypeHeadingAnchors).runSync(tree);
		const [h2, h5] = result.children;

		expect(anchorOf(h2)?.properties).toEqual({
			className: ['docs-heading-anchor'],
			href: '#where-the-types-come-from',
			'aria-label': 'Link to section: Where the types come from',
			'data-copy-button': '',
		});
		expect(anchorOf(h5)?.properties?.href).toBe('#deep');
	});

	it('adds no text to the heading, so its text content stays the heading text', () => {
		const tree: Root = { type: 'root', children: [element('h2', [text('Install')], { id: 'install' })] };

		const [h2] = unified().use(rehypeHeadingAnchors).runSync(tree).children;

		expect(h2.type === 'element' && textOf(h2)).toBe('Install');
		const icons = anchorOf(h2)?.children ?? [];
		expect(icons.map((icon) => icon.type === 'element' && icon.properties?.['aria-hidden'])).toEqual([
			'true',
			'true',
		]);
	});

	it('skips headings without an id, h1, other elements and headings that already hold a link', () => {
		const tree: Root = {
			type: 'root',
			children: [
				element('h1', [text('Title')], { id: 'title' }),
				element('h2', [text('No id')]),
				element('p', [text('Para')], { id: 'para' }),
				element('h3', [element('a', [text('Linked')], { href: '/x' })], { id: 'linked' }),
			],
		};

		const result = unified().use(rehypeHeadingAnchors).runSync(tree);

		expect(result.children.map((node) => node.type === 'element' && node.children.length)).toEqual([1, 1, 1, 1]);
	});

	it('leaves the ids of rehypeHeadingIds unchanged', () => {
		const build = () =>
			({
				type: 'root',
				children: [
					element('h2', [text('Options')]),
					element('h3', [text('Options')]),
					element('h2', [text('Kept')], { id: 'custom' }),
				],
			}) satisfies Root;
		const ids = (tree: Root) =>
			tree.children.map((node) => (node.type === 'element' ? node.properties?.id : undefined));

		const withoutAnchors = unified().use(rehypeHeadingIds).runSync(build());
		const withAnchors = unified().use(rehypeHeadingIds).use(rehypeHeadingAnchors).runSync(build());

		expect(ids(withAnchors)).toEqual(ids(withoutAnchors));
		expect(withAnchors.children.map((node) => anchorOf(node)?.properties?.href)).toEqual([
			'#options',
			'#options-2',
			'#custom',
		]);
	});
});
