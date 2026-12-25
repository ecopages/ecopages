import { AsyncLocalStorage } from 'node:async_hooks';

const renderSignal = new AsyncLocalStorage<AbortSignal | undefined>();

/** Runs a render so a component in it can stop its own work when the render stops. */
export const runWithRenderSignal = <T>(signal: AbortSignal | undefined, render: () => T): T =>
	renderSignal.run(signal, render);

/** The signal that aborts the server render around the caller, or `undefined` when nothing can abort it. */
export const getRenderSignal = (): AbortSignal | undefined => renderSignal.getStore();
