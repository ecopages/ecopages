/**
 * What an app calls to declare code that runs on the server only: parts of a Page and callable functions.
 *
 * @remarks
 * The build finds these calls by name, so `build/find-calls.ts` holds the same names.
 *
 * @module
 */

import { validateStandardSchema, type MiddlewareList, type StandardSchema } from '@ecopages/core';
import { createElement, type FunctionComponent, type ReactNode } from 'react';
import { MISSING_IDENTITY } from './runtime/missing-identity.ts';
import { SlotReference } from './runtime/part-context.ts';
import { assertPartProps } from './runtime/part-props.ts';
import { getPartSignal } from './runtime/part-signal.ts';
import { definePartRefresh, defineServerFunction, readRefreshCheck } from './runtime/server-function.ts';
import type {
	DeclaredIdentity,
	InputOf,
	SendsResult,
	ServerComponentOptions,
	ServerFunction,
	ServerFunctionOptions,
} from './types.ts';

export { anyone } from '@ecopages/core';
export type { CallOptions, PartContext, RefreshCheckContext, ServerFunction, ServerFunctionContext } from './types.ts';

function requireIdentity(identity: DeclaredIdentity | undefined, caller: string): DeclaredIdentity {
	if (identity) return identity;
	throw new Error(
		`${caller}() ${MISSING_IDENTITY}. Set reactPlugin({ experimental: { serverComponents: true } }) in eco.config.ts, and call it as the value of a top-level "export const" in the app or in a package linked to it: the build does not change a package installed in node_modules.`,
	);
}

/**
 * Declares a component that renders on the server only. The browser gets its HTML, never its code.
 *
 * @remarks
 * The part is sent as HTML alone. When it renders an island (`eco.component({ island })`) or a `'use client'` component, takes children or
 * declares `refresh`, it is also sent as React's Flight output, so those pieces work in the browser.
 */
export function serverComponent<
	TSchema extends StandardSchema,
	const TMiddleware extends MiddlewareList = MiddlewareList,
>(
	options: ServerComponentOptions<TSchema, TMiddleware>,
	...build: unknown[]
): FunctionComponent<InputOf<TSchema> & { children?: ReactNode }> {
	const identity = requireIdentity(build[0] as DeclaredIdentity | undefined, 'serverComponent');
	const { input, render, refresh } = options;
	type Parsed = Parameters<typeof render>[0];
	const Part = async ({ children, ...props }: Record<string, unknown>): Promise<ReactNode> => {
		assertPartProps(identity, { children, ...props });
		const parsed = (await validateStandardSchema(input, props)) as Parsed;
		return render(parsed, { children: children as ReactNode, signal: getPartSignal() });
	};
	if (refresh) {
		definePartRefresh(Part, {
			identity,
			input,
			middleware: refresh.middleware,
			check: readRefreshCheck(identity, refresh),
			handler: ({ input: parsed, signal }) =>
				createElement(async () =>
					render(parsed as Parsed, {
						children: createElement(SlotReference, { name: 'children' }),
						signal: signal as AbortSignal,
					}),
				),
		});
	}
	return Object.assign(Part, { displayName: identity.name }) as unknown as FunctionComponent<
		InputOf<TSchema> & object
	>;
}

/**
 * Declares a function that runs on the server and that a client component calls by importing it.
 */
export function serverFunction<
	TSchema extends StandardSchema | undefined = undefined,
	const TMiddleware extends MiddlewareList = MiddlewareList,
	TResult = unknown,
>(
	options: ServerFunctionOptions<TSchema, TMiddleware, TResult> & SendsResult<TResult>,
	...build: unknown[]
): ServerFunction<TSchema, TResult> {
	const identity = requireIdentity(build[0] as DeclaredIdentity | undefined, 'serverFunction');
	return defineServerFunction(identity, options) as unknown as ServerFunction<TSchema, TResult>;
}
