/**
 * The browser packages of React Fast Refresh and whether this process can run it, apart from the refresh compiler
 * so the renderer links the setup script without importing the compiler.
 *
 * @module
 */

import { isProductionRuntime } from '@ecopages/core/integration';

export const REACT_REFRESH_PACKAGE = '@ecopages/react/refresh';
export const REACT_REFRESH_SETUP_PACKAGE = '@ecopages/react/refresh-setup';

/**
 * Whether React Refresh can run in this process: it cannot under a production `NODE_ENV`.
 *
 * @remarks
 * The browser graphs define `process.env.NODE_ENV` from the process, and React Refresh follows it at every level:
 * `react-refresh/runtime`, the only entry its package exports, loads a production file that throws, its development
 * file does nothing under a production `NODE_ENV`, and React DOM's production build has no refresh support. A host
 * that runs in watch mode under a production `NODE_ENV` therefore compiles without React Refresh and links no setup
 * script, so a component edit takes the Page update. `ecopages dev` always runs under `development`.
 */
export function usesReactRefresh(): boolean {
	return !isProductionRuntime();
}

/** The browser modules React Refresh loads, which the development vendor graph builds up front. */
export const REACT_REFRESH_PACKAGES = [REACT_REFRESH_PACKAGE, REACT_REFRESH_SETUP_PACKAGE] as const;
