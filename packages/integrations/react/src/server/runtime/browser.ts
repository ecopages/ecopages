/**
 * What the browser gets in place of a module that declares server parts or functions.
 *
 * @module
 */

import { findLostInJson } from '@ecopages/core/internal/client';
import { foreignBoundaryReference } from '../../hydration/browser/foreign-boundary.ts';
import { getPageState } from '../../hydration/browser/page-runtime-api.ts';
import { createElement, type ComponentType } from 'react';
import type { CallOptions } from '../types.ts';
import { callServerFunction } from './call-server.ts';
import { getServerPartKey } from './part-key.ts';
import { describeForeignAnswer, readFailure } from './read-failure.ts';

const documentKeys = new WeakMap<Document, number>();
let lastDocumentKey = 0;

/** A key that changes with the server document of the page, which a navigation and a development update replace. */
function getDocumentKey(): number {
	const source = getPageState()?.document;
	if (!source) return 0;
	const known = documentKeys.get(source);
	if (known !== undefined) return known;
	documentKeys.set(source, (lastDocumentKey += 1));
	return lastDocumentKey;
}

/**
 * The browser half of a server part: it keeps the HTML the server rendered for the same props.
 *
 * @remarks
 * A boundary reads its HTML when it mounts, so a new server document mounts it again. A part in a Layout that stays
 * through a navigation then shows what the server rendered for the new page, as a part with Flight output does.
 */
export function serverPartReference(id: string, name: string): ComponentType<Record<string, unknown>> {
	const boundary = foreignBoundaryReference({ id, file: name, integration: 'react-server' }, (props) =>
		getServerPartKey(id, props),
	);
	const ServerPart = (props: Record<string, unknown>) => createElement(boundary, { ...props, key: getDocumentKey() });
	return Object.assign(ServerPart, { displayName: name });
}

/**
 * The browser half of a server function: calling it posts the input as JSON and returns the parsed answer.
 *
 * @param readFlight - Reads an answer in React's Flight format. The stub of a function that can send one passes it.
 * @throws {TypeError} Before the request, for input JSON drops or changes, which the schema on the server could accept.
 */
export function serverFunctionReference(
	id: string,
	name: string,
	readFlight?: (response: Response) => Promise<unknown> | undefined,
) {
	return async (input?: unknown, options?: CallOptions): Promise<unknown> => {
		const lost = findLostInJson(input, 'input');
		if (lost) {
			throw new TypeError(
				`${name}: the call got ${lost.what} as ${lost.path}, which JSON drops or changes. Send strings, finite numbers, booleans, null, and plain objects or arrays of them.`,
			);
		}
		const response = await callServerFunction(id, input, options?.signal);
		if (!response.ok) throw await readFailure(name, response);
		const streamed = readFlight?.(response);
		if (streamed) return await streamed;
		if (!response.headers.get('content-type')?.startsWith('application/json')) {
			throw describeForeignAnswer(name, response);
		}
		return ((await response.json()) as { value?: unknown }).value;
	};
}
