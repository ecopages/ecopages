import type { EcoComponent } from '@ecopages/core';
import {
	FOREIGN_SUBTREE_DISPLAY,
	FOREIGN_SUBTREE_KEY_ATTRIBUTE,
	FOREIGN_SUBTREE_TAG,
	getForeignSubtreeKey,
} from '../../hydration/foreign-subtree.ts';
import { createElement, type FunctionComponent } from 'react';
import type { DeclaredIdentity } from '../types.ts';
import type { PartRender } from './flight-server.ts';
import { explainServerError } from './explain-server-error.ts';
import { assertPartProps } from './part-props.ts';
import { getPartSignal } from './part-signal.ts';
import { inspectPart, markInspected } from './inspect-part.ts';
import { isInsideFlight, runInsideHtmlPart } from './inside-flight.ts';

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
		const renderOwn = () => render(props, { children: undefined, signal: getPartSignal() });
		const output = await (
			isInsideFlight() ? renderOwn() : runInsideHtmlPart(`${identity.name} (${identity.file})`, renderOwn)
		).catch((error: unknown) => {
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

/** Refuses the props a part without slots cannot take. */
function assertPlainProps(identity: DeclaredIdentity, props: object): void {
	if ('children' in props) {
		throw new TypeError(
			`${identity.name} (${identity.file}) got children, and its render does not take them. Write render: (input, { children }) => ... in the options, so the build can see it.`,
		);
	}
	assertPartProps(identity, props);
}
