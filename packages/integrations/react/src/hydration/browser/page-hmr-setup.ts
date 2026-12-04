/**
 * Turns on hot updates for the React Page, in development.
 *
 * @remarks
 * Development links this module ahead of the Page bootstrap, and module scripts evaluate in document order, so
 * hot updates are on before the bootstrap activates the Page. Production links no such script, so the HMR handler,
 * the refetch of the server render, the head merge and the overlay code never reach a production build.
 *
 * @module
 */

import { handlePageHmr } from './page-hydration-hmr.ts';
import { enablePageHmr } from './page-hydration.ts';

enablePageHmr(handlePageHmr);
