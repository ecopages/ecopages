import type { PageQuery } from '@ecopages/core';

type Gates = Map<string, PromiseWithResolvers<void>>;

/** Keeps a visitor who sends made-up gate ids from growing the map without end. */
const MAX_GATES = 100;

/**
 * @remarks
 * On `globalThis` because `ecopages dev` evaluates an edited page again, while the release handler keeps the module
 * it was started with.
 */
const gates = ((globalThis as { kitchenSinkStreamingGates?: Gates }).kitchenSinkStreamingGates ??= new Map());

function findGate(key: string): PromiseWithResolvers<void> {
	const found = gates.get(key);
	if (found) return found;

	const oldest = gates.keys().next().value;
	if (gates.size >= MAX_GATES && oldest !== undefined) gates.delete(oldest);

	const created = Promise.withResolvers<void>();
	gates.set(key, created);
	return created;
}

/**
 * @remarks
 * Not a `window` check: the Lit and Radiant DOM shims define `window` on the server.
 */
export const isServer = typeof process !== 'undefined' && Boolean(process.versions?.node);

export function releaseContent(gate: string, part: string): void {
	findGate(`${gate}:${part}`).resolve();
}

/**
 * Whether a request is holding `part` for `gate`, or a release came for it, since this server process started.
 */
export function hasGate(gate: string, part: string): boolean {
	return gates.has(`${gate}:${part}`);
}

/**
 * Holds the late content `part` of a streaming demo page.
 *
 * @remarks
 * A request with a `gate` query waits until a test releases that part, so no test depends on a delay. Any other
 * request waits `delayMs`. The browser has the content at once, as a React Page that hydrates loads it there too.
 */
export function holdContent(query: PageQuery | undefined, part: string, delayMs: number): Promise<void> {
	if (!isServer) return Promise.resolve();
	const gate = query?.gate;
	if (typeof gate !== 'string') return new Promise((resolve) => setTimeout(resolve, delayMs));
	return findGate(`${gate}:${part}`).promise;
}
