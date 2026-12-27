type Gates = Map<string, PromiseWithResolvers<void>>;

const gates = ((globalThis as { reactIslandsGates?: Gates }).reactIslandsGates ??= new Map());

function gate(key: string): PromiseWithResolvers<void> {
	let found = gates.get(key);
	if (!found) {
		found = Promise.withResolvers<void>();
		gates.set(key, found);
	}
	return found;
}

export function openGate(key: string): void {
	gate(key).resolve();
}

/**
 * Waits until the spec opens the gate `name` of this request.
 *
 * @remarks
 * A request with no `gate` query has nobody to open it, so it does not wait. The browser never waits.
 */
export function waitFor(request: string | string[] | undefined, name: string): Promise<void> {
	if (typeof window !== 'undefined' || typeof request !== 'string') return Promise.resolve();
	return gate(`${request}:${name}`).promise;
}
