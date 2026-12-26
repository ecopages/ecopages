import { hydrateSolidRoots } from './hydrate-solid-roots.ts';

/** For the roots with a trigger, whose bootstrap imports this module when the first one fires. */
export const hydrateRoot = hydrateSolidRoots();
