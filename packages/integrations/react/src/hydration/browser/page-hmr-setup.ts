/**
 * Turns on hot updates for the React Page, in development.
 *
 * @remarks
 * Development links this module ahead of the Page bootstrap, and module scripts evaluate in document order, so
 * hot updates are on before the bootstrap activates the Page. Production links no such script, so the HMR handler,
 * the refetch of the server render, the head merge and the overlay code never reach a production build.
 *
 * It hands page hydration the Page root failure state the refresh runtime reads, and imports no part of that
 * runtime, so it loads no React Refresh where development runs without it. It also reports the lazy scripts that a client
 * navigation or a hydration mismatch leaves out.
 *
 * @module
 */

import { recoverRefusedImport, registerHmrHandler } from '@ecopages/core/dev-client';
import { handlePageHmr } from './page-hydration-hmr.ts';
import { reportMissingLazyTriggers, reportReplacedLazyTriggers } from './lazy-trigger-notice.ts';
import { enablePageHmr } from './page-hydration.ts';
import { clearPageRootFailure, markPageRootFailed } from './page-root-failure.ts';

enablePageHmr({
	handleUpdate: handlePageHmr,
	registerHandler: registerHmrHandler,
	recoverRefusedImport,
	markRootFailed: markPageRootFailed,
	clearRootFailure: clearPageRootFailure,
	reportReplacedLazyTriggers,
});

document.addEventListener('eco:after-swap', reportMissingLazyTriggers);
