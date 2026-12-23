import { isServer } from '@solidjs/web';

type Gates = Map<string, PromiseWithResolvers<void>>;

const gates = ((globalThis as { solidGates?: Gates }).solidGates ??= new Map());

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
 * A request with no `gate` query has nobody to open it, so it waits `delayMs` instead. The browser has the content
 * at once, as a Page that hydrates must be able to load it there too.
 */
export function waitFor(request: string | string[] | undefined, name: string, delayMs = 200): Promise<void> {
	if (!isServer) return Promise.resolve();
	if (typeof request !== 'string') return new Promise((resolve) => setTimeout(resolve, delayMs));
	return gate(`${request}:${name}`).promise;
}
