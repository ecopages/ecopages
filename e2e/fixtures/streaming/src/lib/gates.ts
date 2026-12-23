type Gates = Map<string, PromiseWithResolvers<void>>;

const gates = ((globalThis as { streamingGates?: Gates }).streamingGates ??= new Map());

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
 * Waits until the spec opens the gate `name` of this request, so it decides the order boundaries settle in.
 *
 * @remarks
 * A request with no `gate` query has nobody to open it, so it waits `delayMs` instead.
 */
export function waitFor(request: string | string[] | undefined, name: string, delayMs = 200): Promise<void> {
	if (typeof request !== 'string') return new Promise((resolve) => setTimeout(resolve, delayMs));
	return gate(`${request}:${name}`).promise;
}
