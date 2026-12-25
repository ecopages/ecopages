import type { DeclaredIdentity } from '../types.ts';
import { findUnsendable } from './sendable-props.ts';

/**
 * Refuses a prop of a part that JSON would drop or change, such as a `Date` or a function.
 *
 * @remarks
 * A part is found again by a key made from its props, which leaves such values out. Two parts that differ only in one
 * would show the same content after a navigation, and a refresh sends the props as JSON.
 */
export function assertPartProps({ name, file }: DeclaredIdentity, props: object): void {
	const lost = findUnsendable(props, 'props');
	if (!lost) return;
	throw new TypeError(
		`${name} (${file}) got ${lost.what} as ${lost.path}, which cannot be sent to a server component. Pass strings, finite numbers, booleans, null, and plain objects or arrays of them.`,
	);
}
