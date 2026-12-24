type HtmlNode = {
	type: string;
	tagName?: string;
	value?: string;
	properties?: Record<string, unknown>;
	children?: HtmlNode[];
};

function textOf(node: HtmlNode): string {
	return node.value ?? node.children?.map(textOf).join('') ?? '';
}

/**
 * Lets the wide parts of a post scroll by themselves, so they do not push the page on a phone: every table gets an
 * element around it that scrolls, and a code block scrolls as it is.
 *
 * @remarks
 * `tabIndex` lets the keyboard reach both, which not every browser does by itself. A table is named after the heading
 * above it, and a repeated name gets a number. Parts inside a list, a quote or a component are found too; a `<table>`
 * or `<pre>` written as JSX stays as it is.
 */
export function rehypeScrollParts() {
	return (tree: HtmlNode): void => {
		const uses = new Map<string, number>();
		let heading = 'Table';

		function scrollable(node: HtmlNode): HtmlNode {
			if (/^h[1-6]$/.test(node.tagName ?? '')) heading = textOf(node).trim() || 'Table';
			if (node.tagName === 'pre') return { ...node, properties: { ...node.properties, tabIndex: 0 } };
			if (node.tagName !== 'table') {
				node.children = node.children?.map(scrollable);
				return node;
			}
			const count = (uses.get(heading) ?? 0) + 1;
			uses.set(heading, count);
			const name = count === 1 ? heading : `${heading} ${count}`;
			return {
				type: 'element',
				tagName: 'div',
				properties: { className: ['table-scroll'], tabIndex: 0, role: 'group', 'aria-label': name },
				children: [node],
			};
		}

		scrollable(tree);
	};
}
