type Gates = Map<string, PromiseWithResolvers<void>>;

const gates = ((globalThis as { basePathGates?: Gates }).basePathGates ??= new Map());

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

/** Waits until the spec opens the gate `name` of its request, so it decides the order boundaries settle in. */
export function waitFor(request: string | undefined, name: string): Promise<void> {
	return request === undefined ? Promise.resolve() : gate(`${request}:${name}`).promise;
}
