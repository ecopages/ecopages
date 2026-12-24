import type { Element, ElementContent, Root, RootContent } from 'hast';
import type { Plugin } from 'unified';

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

function textContent(node: Root | RootContent | ElementContent): string {
	if (node.type === 'text') return node.value;
	if ('children' in node) return node.children.map(textContent).join('');
	return '';
}

/**
 * Puts every Markdown table in a region that scrolls sideways, `<div class="docs-table-region">`.
 *
 * @remarks
 * The table stays a table, so it fills the article on a wide screen, and the region scrolls when a narrow one cannot
 * hold it. `tabindex="0"` lets the keyboard reach the region, which not every browser does for a scroll container by
 * itself. The region is named after the heading above it, and a repeated name gets a number. Extraction never runs
 * rehype plugins, so search and `llms.txt` are unchanged.
 */
export const rehypeTableRegions: Plugin<[], Root> = () => (tree) => {
	const uses = new Map<string, number>();
	let heading = 'Table';

	function nextName(): string {
		const count = (uses.get(heading) ?? 0) + 1;
		uses.set(heading, count);
		return count === 1 ? heading : `${heading} ${count}`;
	}

	function wrapTables(parent: Root | Element): void {
		for (const [index, child] of parent.children.entries()) {
			if (child.type !== 'element') continue;
			if (HEADINGS.has(child.tagName)) heading = textContent(child).trim().replace(/\s+/g, ' ');
			if (child.tagName !== 'table') {
				wrapTables(child);
				continue;
			}
			parent.children[index] = {
				type: 'element',
				tagName: 'div',
				properties: {
					className: ['docs-table-region'],
					tabIndex: 0,
					role: 'region',
					'aria-label': nextName(),
				},
				children: [child],
			};
		}
	}

	wrapTables(tree);
};
