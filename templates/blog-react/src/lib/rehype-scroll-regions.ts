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
 * Lets the wide parts of a post scroll by themselves, so they do not push the page on a phone: every table gets a
 * region around it, and a code block scrolls as it is.
 *
 * @remarks
 * `tabIndex` lets the keyboard reach both, which not every browser does by itself. The name of a region is the heading
 * above it, and a repeated name gets a number.
 */
export function rehypeScrollRegions() {
	return (tree: HtmlNode): void => {
		const uses = new Map<string, number>();
		let heading = 'Table';
		tree.children = tree.children?.map((node) => {
			if (/^h[1-6]$/.test(node.tagName ?? '')) heading = textOf(node);
			if (node.tagName === 'pre') return { ...node, properties: { ...node.properties, tabIndex: 0 } };
			if (node.tagName !== 'table') return node;
			const count = (uses.get(heading) ?? 0) + 1;
			uses.set(heading, count);
			return {
				type: 'element',
				tagName: 'div',
				properties: {
					className: ['table-region'],
					tabIndex: 0,
					role: 'region',
					'aria-label': count === 1 ? heading : `${heading} ${count}`,
				},
				children: [node],
			};
		});
	};
}
