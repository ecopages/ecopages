/**
 * What a production start uses: the app a server graph creates, and helpers from modules that load no build or dev
 * code.
 *
 * @remarks
 * A renderer or a running app imports these from here, not from `@ecopages/core/build`: that barrel loads the
 * bundler and the parsers. The server graph binds `createApp` to {@link createAppFromServerGraph} and
 * `loadEcoPagesConfig` to {@link loadServeConfigFromServerGraph} from here, so the app loads the serve config the
 * build recorded in `eco.serve.mjs`, never the config, and reaches build and dev only through the host the CLI hands
 * it. `scripts/check-portability.ts` walks this entry
 * and fails when it reaches build or dev code.
 */
export { createAppFromServerGraph } from './adapters/create-app-from-server-graph.ts';
export type { EcopagesAppOptions } from './adapters/create-app-from-server-graph.ts';
export { loadServeConfigFromServerGraph } from './config/load-serve-config.ts';
export type { ServeConfig, ServeConfigData } from './deployment/serve-config.ts';
export { EcopagesApp } from './adapters/node/create-app.ts';
export type { AppStartInfo, OnAppStartCallback } from './adapters/node/create-app.ts';
export type { OnStopCallback } from './adapters/node/app-stop.ts';
export type { AppHost, BuildHost, DevHost } from './adapters/app-host.ts';
export type { AssetResolver } from './assets/asset-processing-service/asset-resolver.ts';
export {
	loadProductionServerModules,
	missingProductionServerModuleError,
} from './build/server/server-modules-manifest.ts';
export { isProductionRuntime } from './environment.ts';
export { findIntegrationForFile } from './plugins/find-integration-for-file.ts';
export { contentHash } from './utils/content-hash.ts';
export { SourceKeys, toSourceKey } from './utils/source-key.ts';
export { defineServeIntegration } from './plugins/define-integration.ts';
export type { IntegrationRendererFactory, ServeIntegration } from './plugins/integration-plugin.ts';
