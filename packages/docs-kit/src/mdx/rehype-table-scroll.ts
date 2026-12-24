import type { Element, Nodes, Parents, Root } from 'hast';
import type { Plugin } from 'unified';

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

function textContent(node: Nodes): string {
	if (node.type === 'text') return node.value;
	if ('children' in node) return node.children.map(textContent).join('');
	return '';
}

/**
 * Puts every Markdown table in an element that scrolls sideways, `<div class="docs-table-scroll">`.
 *
 * @remarks
 * The table stays a table, so it fills the article on a wide screen, and the element around it scrolls when a narrow
 * one cannot hold it. `tabindex="0"` lets the keyboard reach that element, which not every browser does for a scroll
 * container by itself. It is a group named after the heading above it, and a repeated name gets a number; a region
 * would add a landmark for each table. A Markdown table inside a component is found too, while a `<table>` written as
 * JSX is a component of the page and stays as it is. Extraction never runs rehype plugins, so search and `llms.txt`
 * are unchanged.
 */
export const rehypeTableScroll: Plugin<[], Root> = () => (tree) => {
	const uses = new Map<string, number>();
	let heading = 'Table';

	function nextName(): string {
		const count = (uses.get(heading) ?? 0) + 1;
		uses.set(heading, count);
		return count === 1 ? heading : `${heading} ${count}`;
	}

	function wrapTable(table: Element): Element {
		return {
			type: 'element',
			tagName: 'div',
			properties: { className: ['docs-table-scroll'], tabIndex: 0, role: 'group', 'aria-label': nextName() },
			children: [table],
		};
	}

	function wrapTables(parent: Parents): void {
		for (const [index, child] of parent.children.entries()) {
			if (!('children' in child)) continue;
			if (child.type === 'element' && child.tagName === 'table') {
				parent.children[index] = wrapTable(child);
				continue;
			}
			if (child.type === 'element' && HEADINGS.has(child.tagName)) {
				heading = textContent(child).trim().replace(/\s+/g, ' ') || 'Table';
			}
			wrapTables(child);
		}
	}

	wrapTables(tree);
};
