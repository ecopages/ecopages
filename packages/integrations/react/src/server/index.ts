/**
 * What an app calls to declare code that runs on the server only: parts of a Page and callable functions.
 *
 * @remarks
 * The build finds these calls by name, so `build/find-calls.ts` holds the same names.
 *
 * @module
 */

import { validateStandardSchema, type MiddlewareList, type StandardSchema } from '@ecopages/core';
import type { FunctionComponent, ReactNode } from 'react';
import { createServerPart } from './runtime/server-part.ts';
import type { FlightRuntime, PartRender } from './runtime/flight-server.ts';
import { MISSING_IDENTITY } from './runtime/missing-identity.ts';
import { definePartRefresh, defineServerFunction, readRefreshCheck } from './runtime/server-function.ts';
import type {
	DeclaredIdentity,
	InputOf,
	SendsResult,
	ServerComponentOptions,
	ServerFunction,
	ServerFunctionOptions,
} from './types.ts';

export { anyone } from './runtime/caller-check.ts';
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
 * The part is sent as HTML alone. When it renders an island (`eco.component({ island })`), takes children or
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
	const flight = build[1] as FlightRuntime | undefined;
	const { input, render, refresh } = options;
	const renderParsed = render as PartRender;
	const renderProps: PartRender = async (props, context) =>
		renderParsed((await validateStandardSchema(input, props)) as Record<string, unknown>, context);
	if (!flight) return createServerPart(identity, renderProps) as FunctionComponent<InputOf<TSchema> & object>;

	const part = flight.createPart(identity, renderProps);
	if (refresh) {
		definePartRefresh(part, {
			identity,
			input,
			middleware: refresh.middleware,
			check: readRefreshCheck(identity, refresh),
			handler: ({ input: props, signal }) =>
				flight.renderPart(renderParsed, props as Record<string, unknown>, signal as AbortSignal),
			flight,
		});
	}
	return part as FunctionComponent<InputOf<TSchema> & object>;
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
	return defineServerFunction(identity, options, build[1] as FlightRuntime | undefined) as unknown as ServerFunction<
		TSchema,
		TResult
	>;
}
