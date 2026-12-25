import type { EcoComponent } from '@ecopages/core';
import {
	FOREIGN_SUBTREE_DISPLAY,
	FOREIGN_SUBTREE_KEY_ATTRIBUTE,
	FOREIGN_SUBTREE_TAG,
	getForeignSubtreeKey,
} from '@ecopages/react/foreign-subtree';
import { createElement, type FunctionComponent } from 'react';
import type { DeclaredIdentity } from '../types.ts';
import type { PartRender } from './flight-server.ts';
import { explainServerError } from './explain-server-error.ts';
import { getPartSignal } from './part-signal.ts';
import { inspectPart, markInspected } from './inspect-part.ts';
import { isInsideFlight } from './inside-flight.ts';

/**
 * The server half of a part: ordinary React renders it, inside the element whose HTML the browser keeps.
 *
 * @remarks
 * It is the boundary React already uses for a Component of another Integration. The browser build puts
 * `serverPartReference` with the same id in its place, which gives the same key for the same props.
 *
 * Ordinary React also renders hooks and drops event handlers without a word, so the part would arrive as a dead button.
 * The build refuses the ones it can read, and `inspectPart` finds the others as the part renders.
 */
export function createServerPart(
	identity: DeclaredIdentity,
	render: PartRender,
): FunctionComponent<Record<string, unknown>> {
	const component: EcoComponent = Object.assign(() => null, {
		config: { identity: { id: identity.id, file: identity.file, integration: 'react-server' } },
	});
	const Content = markInspected(async (props: Record<string, unknown>) => {
		const output = await render(props, { children: undefined, signal: getPartSignal() }).catch((error: unknown) => {
			explainServerError(error, identity.name);
			throw error;
		});
		return isInsideFlight() ? output : inspectPart(output, identity);
	});
	return Object.assign(
		(props: Record<string, unknown>) => {
			assertPlainProps(identity, props);
			if (isInsideFlight()) return createElement(Content, props);
			return createElement(
				FOREIGN_SUBTREE_TAG,
				{
					[FOREIGN_SUBTREE_KEY_ATTRIBUTE]: getForeignSubtreeKey(component, props),
					style: { display: FOREIGN_SUBTREE_DISPLAY },
				},
				createElement(Content, props),
			);
		},
		{ displayName: identity.name },
	);
}

/**
 * @remarks
 * The key leaves out what the server and the browser cannot compare, so two parts that differ only in such a prop
 * would share their HTML after a navigation.
 */
function assertPlainProps({ name, file }: DeclaredIdentity, props: object): void {
	for (const [prop, value] of Object.entries(props)) {
		if (prop === 'children') {
			throw new TypeError(
				`${name} (${file}) got children, and its render does not take them. Write render: (input, { children }) => ... in the options, so the build can see it.`,
			);
		}
		if (typeof value === 'function' || typeof value === 'symbol') {
			throw new TypeError(
				`${name} (${file}) got the prop "${prop}", which cannot be sent to a server part. Pass strings, numbers, booleans, and plain objects or arrays of them.`,
			);
		}
	}
}
