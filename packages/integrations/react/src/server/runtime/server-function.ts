import type { MiddlewareList, StandardSchema } from '@ecopages/core';
import { readCallerCheck, type CallerCheck, type Callers } from './caller-check.ts';
import type { FlightRuntime } from './flight-server.ts';
import type { DeclaredIdentity, ServerFunctionOptions } from '../types.ts';

/** A declared function as the endpoint runs it. */
export type ServerFunctionDefinition = CallerCheck & {
	identity: DeclaredIdentity;
	input: StandardSchema | undefined;
	/** Refuses the parsed input of a refresh by throwing. */
	check?: (context: Record<string, unknown>) => unknown;
	handler: (context: Record<string, unknown>) => unknown;
	/** Set when the result is sent as Flight output instead of JSON. */
	flight?: FlightRuntime;
};

const definitions = new WeakMap<object, ServerFunctionDefinition>();

/** What a function that has run says of its calls. */
type EvaluatedGates = { callers: Callers; checksInput: boolean };

const evaluatedGates = new Map<string, EvaluatedGates>();

/**
 * Records a declared function and returns what its importers see on the server, which refuses to be called.
 *
 * @remarks
 * A client component renders on the server too, so its import of the function is this one. A call there would skip
 * its guard, since no request of its own came in.
 */
export function defineServerFunction<
	TSchema extends StandardSchema | undefined,
	TMiddleware extends MiddlewareList,
	TReturn,
>(identity: DeclaredIdentity, options: ServerFunctionOptions<TSchema, TMiddleware, TReturn>): () => Promise<never> {
	const reference = () =>
		Promise.reject(
			new Error(
				`${identity.name} (${identity.file}) was called while the server rendered. Call it from an event handler or an effect in the browser; on the server, call the code its handler calls.`,
			),
		);
	define(reference, { ...options, identity } as unknown as DeclaredDefinition);
	return reference;
}

/**
 * The function that checks the props of a refresh, if there is one to run.
 *
 * @throws When a guard decides who may refresh the part and nothing says which props they may ask for.
 */
export function readRefreshCheck(
	{ name, file }: DeclaredIdentity,
	refresh: { middleware: MiddlewareList; check?: unknown },
): ServerFunctionDefinition['check'] {
	if (typeof refresh.check === 'function') return refresh.check as ServerFunctionDefinition['check'];
	if (refresh.check === 'any-props') return undefined;
	const label = `${name} (${file})`;
	if (readCallerCheck(name, label, refresh.middleware).callers !== 'anyone') {
		throw new TypeError(
			`The refresh of ${label} has a guard and no "check", so whoever the guard lets in could ask for the part with any props, such as the id of someone else's order. Add check: ({ input, locals }) => ... that throws an HttpError, or check: 'any-props' when all props are harmless.`,
		);
	}
	return undefined;
}

/** Records what a refresh of `part` runs: the same gates as a call to a function, then the part's own render. */
export function definePartRefresh(part: object, definition: DeclaredDefinition): void {
	define(part, definition);
}

type DeclaredDefinition = Omit<ServerFunctionDefinition, keyof CallerCheck> & {
	middleware: MiddlewareList | undefined;
};

/** Checks a definition when its module loads, so a build or start fails and not a visitor's first call. */
function define(reference: object, definition: DeclaredDefinition): void {
	const { id, name, file } = definition.identity;
	const { middleware, ...rest } = definition;
	const check = readCallerCheck(name, `${name} (${file})`, middleware);
	definitions.set(reference, { ...rest, ...check });
	evaluatedGates.set(id, { callers: check.callers, checksInput: rest.check !== undefined });
}

/**
 * Gives what `declared` defines, if anything, the runtime that sends its elements.
 *
 * @param page - What stands for `declared` in Pages, and is found as the same definition.
 */
export function setFlightRuntime(declared: object, flight: FlightRuntime, page = declared): void {
	const definition = definitions.get(declared);
	if (definition) definitions.set(page, Object.assign(definition, { flight }));
}

/** Who may call the function `id` and whether its input is checked, or `undefined` when no module that declares it has run. */
export const getEvaluatedGates = (id: string): EvaluatedGates | undefined => evaluatedGates.get(id);

/** The definition behind an export, or `undefined` for a value `serverFunction()` did not make. */
export function getServerFunctionDefinition(value: unknown): ServerFunctionDefinition | undefined {
	return typeof value === 'function' ? definitions.get(value) : undefined;
}
