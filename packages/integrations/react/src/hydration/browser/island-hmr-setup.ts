/**
 * Turns on hot updates for React Island Hosts, in development.
 *
 * @remarks
 * Development links this module ahead of the island bootstrap, and module scripts evaluate in document order, so hot
 * updates are on before the bootstrap imports a module. Production links no such script, so its islands load no code
 * that only development needs.
 *
 * @module
 */

import { createIslandHmr } from './island-hydration-hmr.ts';
import { getIslandHydrationRuntime } from './island-runtime.ts';

getIslandHydrationRuntime().hmr = createIslandHmr();
