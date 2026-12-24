import { DEV_TRANSFORM_URL_PREFIX } from './hmr-asset-paths.ts';

/**
 * The names the recovery script and the browser code that talks to it share.
 *
 * @remarks
 * They live apart from the script's source so that code every production build carries, such as
 * `recoverRefusedImport()`, can name an event without keeping the source of the script in the build.
 */

/** The URL that answers with the vendor graph version a document rendered now is stamped with. */
export const DEV_BUILD_VERSION_URL = `${DEV_TRANSFORM_URL_PREFIX}/@build`;

/**
 * The query parameter of {@link DEV_BUILD_VERSION_URL} that names a dev module or vendor URL to compare: the answer is
 * `409` when the URL names a version the server no longer serves. It does not request the module.
 */
export const DEV_BUILD_URL_PARAM = 'url';

/** The header of a `409` to {@link DEV_BUILD_URL_PARAM} that names the URL the outdated module has now. */
export const DEV_CURRENT_MODULE_HEADER = 'x-ecopages-current-module';

/** The query parameter of the `/_hmr` URL that names the newest `ClientBridgeEvent.change` the page holds. */
export const DEV_CHANGE_PARAM = 'change';

/**
 * The event the HMR client dispatches on `window` to reload a document the server says holds an outdated build or
 * missed a change, so that reload counts against the same budget as the ones the recovery script starts.
 */
export const DEV_RECOVER_EVENT = 'eco:dev-recover';

/**
 * The event the HMR client dispatches on `window` for a reload the server asks for on purpose, which the recovery
 * script runs once the dev server answers, without counting it.
 */
export const DEV_RELOAD_EVENT = 'eco:dev-reload';

/**
 * The event the HMR client dispatches on `window` once the server names the version the document holds, so the
 * count of recovery reloads ends.
 */
export const DEV_CONFIRM_EVENT = 'eco:dev-confirm';
