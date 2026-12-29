/**
 * The browser side of `ecopages dev`: HMR handlers, build errors, lost lazy scripts, hydration timing and the dev toolbar contract.
 *
 * @remarks
 * Kept apart from `@ecopages/core/client`, which server-rendered modules such as `@ecopages/react/router` import,
 * so a production start never loads HMR or dev toolbar code.
 */
export {
	type HmrHandler,
	registerHmrHandler,
	readModuleVersion,
	reloadIfModuleIsOutdated,
	watchModuleImport,
} from './hmr/client/hmr-handler-registry.ts';
export { isHmrConnected, readHydrationDuration, reportHydrationDuration } from './hmr/client/hmr-session.ts';
export { reportBuildError } from './hmr/client/build-error-presentation.ts';
export {
	type BuildErrorListener,
	type BuildErrorSnapshot,
	subscribeToBuildErrors,
} from './hmr/client/build-error-registry.ts';
/** Lets Integration packages recover from a dev module the server refused; see its TSDoc. */
export { recoverRefusedImport } from './hmr/client/refused-import.ts';
export { findVersionedUrl } from './hmr/client/versioned-module-url.ts';
export {
	listLazyScripts,
	type MissingLazyTriggersOptions,
	reportMissingLazyTriggers,
} from './client/lazy-trigger-report.ts';
export { getHmrUpdateBatch } from './hmr/client/hmr-update-batch.ts';
export { type DefineDevToolOptions, defineDevTool } from './dev-toolbar/define-dev-tool.ts';
export {
	DEV_MANIFEST_ELEMENT_ID,
	type DevManifestAsset,
	type DevManifestPageBrowserGraph,
	type EcoDevManifest,
} from './dev-toolbar/dev-toolbar-manifest-contract.ts';
