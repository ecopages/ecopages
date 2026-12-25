import { isHiddenTag } from '@ecopages/core/integration';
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
 * @remarks
 * React takes children it gets as arguments for written out, and asks no `key` of them, as in the fragment itself. It
 * makes a single one no list, which would change the ids of `useId`, so a list of one stays a prop.
 */
function cloneFragment(react: ReactRuntimeModules['react'], fragment: ReactElement<ElementProps>, children: ReactNode) {
	return Array.isArray(children) && children.length > 1
		? react.cloneElement(fragment, undefined, ...(children as ReactNode[]))
		: react.cloneElement(fragment, { children });
}

/**
 * Adds `attributes` to the first HTML element `node` shows, looking into lists and fragments.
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
		return added && nodes.with(index, added);
	}
	if (!isElement(react, node) || hasNoElement(react, node)) return undefined;
	if (node.type === react.Fragment) {
		const children = addToFirstElement(react, node.props.children, attributes);
		return children && cloneFragment(react, node, children);
	}
	if (typeof node.type !== 'string' || node.props.style?.display === 'contents') return undefined;
	if (Object.keys(attributes).some((name) => name in node.props)) return undefined;
	return react.cloneElement(node, attributes);
}
