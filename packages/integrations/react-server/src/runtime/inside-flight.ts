import { AsyncLocalStorage } from 'node:async_hooks';

const flightRender = new AsyncLocalStorage<true>();

/** Runs `render` so that the parts inside it know they are part of a Flight render and add no boundary of their own. */
export const runInsideFlight = <T>(render: () => T): T => flightRender.run(true, render);

export const isInsideFlight = (): boolean => flightRender.getStore() === true;
