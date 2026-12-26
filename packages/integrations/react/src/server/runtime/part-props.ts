import type { DeclaredIdentity } from '../types.ts';
import { findUnsendable } from './sendable-props.ts';

/**
 * Refuses children a part does not take, and a prop that JSON would drop or change, such as a `Date` or a function.
 *
 * @remarks
 * A part is found again by a key made from its props, which leaves such values out. Two parts that differ only in one
 * would show the same content after a navigation, and a refresh sends the props as JSON.
 */
export function assertPartProps({ name, file, takesChildren }: DeclaredIdentity, props: object): void {
	const { children, ...sent } = props as { children?: unknown };
	if (children !== undefined && !takesChildren) {
		throw new TypeError(
			`${name} (${file}) got children, and its render does not take them. Write render: (input, { children }) => ... in the options, so the build can see it.`,
		);
	}
	const lost = findUnsendable(sent, 'props');
	if (!lost) return;
	throw new TypeError(
		`${name} (${file}) got ${lost.what} as ${lost.path}, which cannot be sent to a server component. Pass strings, finite numbers, booleans, null, and plain objects or arrays of them.`,
	);
}
