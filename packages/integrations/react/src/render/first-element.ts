import type { ContentWrapper } from '@ecopages/core/integration';
import { isHiddenTag } from '@ecopages/core/internal/server';
import type { ReactElement, ReactNode } from 'react';
import type { ReactRuntimeModules } from './react-runtime.ts';

type ElementProps = { children?: ReactNode; style?: { display?: unknown }; [attribute: string]: unknown };

function isElement(react: ReactRuntimeModules['react'], node: ReactNode): node is ReactElement<ElementProps> {
	return react.isValidElement(node);
}

/** Whether `node` shows no element, so the first one can only come after it. */
function hasNoElement(react: ReactRuntimeModules['react'], node: ReactNode): boolean {
	if (node === null || node === undefined || typeof node !== 'object') return true;
	return isElement(react, node) && typeof node.type === 'string' && isHiddenTag(node.type);
}

/**
 * Adds `attributes` to the first HTML element `node` shows, looking into lists and fragments.
 *
 * @remarks
 * React marks the children it has checked for a `key`, and a copy has no mark, so one in a list gets its index as key.
 * Keys do not change the ids of `useId`.
 *
 * @returns The same tree with that element, or `undefined` when only a render can tell which element comes first, as
 * with a component or a `<Suspense>`, or when the element is no place for them: it has no box or holds them already.
 */
export function addToFirstElement(
	react: ReactRuntimeModules['react'],
	node: ReactNode,
	attributes: Record<string, string | undefined>,
): ReactNode | undefined {
	if (Array.isArray(node)) {
		const nodes: ReactNode[] = node;
		const index = nodes.findIndex((child) => !hasNoElement(react, child));
		const added = index < 0 ? undefined : addToFirstElement(react, nodes[index], attributes);
		if (!isElement(react, added)) return added && nodes.with(index, added);
		return nodes.with(index, react.cloneElement(added, { key: added.key ?? index }));
	}
	if (!isElement(react, node) || hasNoElement(react, node)) return undefined;
	if (node.type === react.Fragment) {
		const children = addToFirstElement(react, node.props.children, attributes);
		return children && react.cloneElement(node, { children });
	}
	if (typeof node.type !== 'string' || node.props.style?.display === 'contents') return undefined;
	if (Object.keys(attributes).some((name) => name in node.props)) return undefined;
	return react.cloneElement(node, attributes);
}

/**
 * Puts the lazy trigger that `wrapper` holds on the content of a Component.
 *
 * @remarks
 * The element of `wrapper` goes only around content whose first element React has yet to render. It would hide from
 * React where that content stands: React writes a document only when `<html>` is the root of the tree, and late rows
 * only inside a table it knows of. One element with one child leaves the ids of `useId` as they are, unlike a list.
 */
export function addLazyTrigger(
	react: ReactRuntimeModules['react'],
	content: ReactNode,
	{ tag, attributes }: ContentWrapper,
): ReactNode {
	return (
		addToFirstElement(react, content, { 'data-eco-trigger': attributes['data-eco-trigger'] }) ??
		react.createElement(tag, attributes, content)
	);
}
