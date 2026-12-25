import { AsyncLocalStorage } from 'node:async_hooks';

const renderSignal = new AsyncLocalStorage<AbortSignal | undefined>();

/** Runs a render so a component in it can stop its own work when the render stops. */
export const runWithRenderSignal = <T>(signal: AbortSignal | undefined, render: () => T): T =>
	renderSignal.run(signal, render);

/**
 * The signal React renders the caller's tree with: it aborts when the visitor leaves and when the render reaches its
 * time limit. `undefined` outside a render.
 *
 * @remarks
 * HTML that is shared or cached waits for no visitor, so there it aborts at the time limit alone.
 */
export const getRenderSignal = (): AbortSignal | undefined => renderSignal.getStore();
