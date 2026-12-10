import type { Element, ElementContent, Root, RootContent } from 'hast';
import type { Plugin } from 'unified';
import { COPY_ICON_SHAPES, LINK_ICON_SHAPES } from '../components/copy-icons.ts';
import { HEADING_ANCHOR_CLASS } from '../components/heading-anchors.ts';
import { copyIconHast } from './copy-icons-hast.ts';

const SECTION_HEADINGS = new Set(['h2', 'h3', 'h4', 'h5', 'h6']);

function textContent(node: Root | RootContent | ElementContent): string {
	if (node.type === 'text') return node.value;
	if ('children' in node) return node.children.map(textContent).join('');
	return '';
}

function visitElements(node: Root | Element, visit: (element: Element) => void): void {
	for (const child of node.children) {
		if (child.type !== 'element') continue;
		visit(child);
		visitElements(child, visit);
	}
}

/**
 * Appends a link to itself to every section heading (`h2`–`h6`) that has an `id`.
 *
 * @remarks
 * Runs after `rehypeHeadingIds`, so it reaches every heading that plugin gave an id. The link is a plain
 * `href="#id"`, which works without JavaScript; `registerHeadingAnchors()` adds the copy. Its name is the
 * `aria-label` and its icons are `aria-hidden`, so it adds no text to the heading: the TOC, which labels each entry
 * with the heading's `textContent`, lists the heading as before. Extraction never runs rehype plugins, so search and
 * `llms.txt` are unchanged. A heading that already holds a link gets none, since links do not nest.
 */
export const rehypeHeadingAnchors: Plugin<[], Root> = () => (tree) => {
	visitElements(tree, (element) => {
		const id = element.properties?.id;
		if (!SECTION_HEADINGS.has(element.tagName) || typeof id !== 'string' || id === '') return;
		let holdsLink = false;
		visitElements(element, (child) => {
			if (child.tagName === 'a') holdsLink = true;
		});
		if (holdsLink) return;

		const label = textContent(element).trim().replace(/\s+/g, ' ');
		element.children.push({
			type: 'element',
			tagName: 'a',
			properties: {
				className: [HEADING_ANCHOR_CLASS],
				href: `#${id}`,
				'aria-label': `Link to section: ${label}`,
				'data-copy-button': '',
			},
			children: [copyIconHast('copy', LINK_ICON_SHAPES), copyIconHast('check', COPY_ICON_SHAPES.check)],
		});
	});
};
