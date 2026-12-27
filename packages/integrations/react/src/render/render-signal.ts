import { AsyncLocalStorage } from 'node:async_hooks';

const renderSignal = new AsyncLocalStorage<AbortSignal | undefined>();

/** Runs a render so a component in it can stop its own work when the render stops. */
export const runWithRenderSignal = <T>(signal: AbortSignal | undefined, render: () => T): T =>
	renderSignal.run(signal, render);

/**
 * Calls `abort` when `signal` aborts, in the async context this function was called in.
 *
 * @remarks
 * An event listener runs in the context of what aborts, such as a timer or a closed connection. React's development
 * build renders a suspended component again while it aborts, to name it in the error. Outside the context of its render
 * that component would find no signal, and start work nothing stops.
 *
 * @returns Stops listening.
 */
export function onRenderAbort(signal: AbortSignal, abort: () => void): () => void {
	const listener = AsyncLocalStorage.bind(abort);
	if (signal.aborted) listener();
	else signal.addEventListener('abort', listener, { once: true });
	return () => signal.removeEventListener('abort', listener);
}

/**
 * The signal React renders the caller's tree with: it aborts when the visitor leaves and when the render reaches its
 * time limit. `undefined` outside a render.
 *
 * @remarks
 * HTML that is shared or cached waits for no visitor, so there it aborts at the time limit alone.
 */
export const getRenderSignal = (): AbortSignal | undefined => renderSignal.getStore();
