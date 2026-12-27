/**
 * The marks around the children a Solid tree passes to a Component of another Integration.
 *
 * @remarks
 * The owner of the Component puts the children where it wants. The marks tell the browser which part of the server
 * HTML is theirs, so it can tell it from the part that depends on the props alone. They carry the hydration key of
 * the subtree, since a Component can hold others with children of their own.
 */

const startOf = (key: string) => `eco-children ${key}`;
const endOf = (key: string) => `/eco-children ${key}`;

/** The HTML of children with its marks. Without a key the tree does not hydrate, and nothing reads the marks. */
export function markChildren(html: string, key: string): string {
	return key ? `<!--${startOf(key)}-->${html}<!--${endOf(key)}-->` : html;
}

/**
 * Takes the marked children out of `element`.
 *
 * @returns The end mark of each place that held them, which new children go before. `undefined` when the owner changed
 * the marks, so the element may still hold the children.
 */
export function removeMarkedChildren(element: Element, key: string): Comment[] | undefined {
	const starts: Comment[] = [];
	const comments = document.createTreeWalker(element, NodeFilter.SHOW_COMMENT);
	while (comments.nextNode()) {
		const comment = comments.currentNode as Comment;
		if (comment.data === startOf(key)) starts.push(comment);
	}
	const ends: Comment[] = [];
	for (const start of starts) {
		let next = start.nextSibling;
		while (next && !(next.nodeType === Node.COMMENT_NODE && (next as Comment).data === endOf(key))) {
			next.remove();
			next = start.nextSibling;
		}
		if (!next) return undefined;
		ends.push(next as Comment);
	}
	return ends.length > 0 ? ends : undefined;
}
