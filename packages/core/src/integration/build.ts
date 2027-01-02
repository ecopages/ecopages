/**
 * The build half of an Integration: what its main entry adds to the serve half for dev and build.
 *
 * @remarks
 * The build Integration class, build plugins, HMR strategies, dev transform contributors, static export and asset
 * processing. A production start never loads it; `@ecopages/core/integration` holds the renderer contract.
 */
export { AssetProcessingService } from '../assets/asset-processing-service/asset-processing.service.ts';
export { runtimeResolveConditions } from '../build/rolldown/resolve-conditions.ts';
export { requireBuildRuntime } from '../utils/app-runtime.ts';
export { assertInlinedFileAllowed } from '../utils/denied-browser-files.ts';
export {
	DEV_TRANSFORM_URL_PREFIX,
	type DevTransformBundleContributor,
	type DevTransformFileAccess,
	type DevTransformVendorEntries,
} from '../dev/transform-server/index.ts';
export { isRegisteredDevTransformEntrypoint, isRegisteredScriptEntrypoint } from '../hmr/hmr-entrypoint-output.ts';
export type { HmrRegisteredEntrypointsContext } from '../hmr/hmr-registered-entrypoints-context.ts';
export { HmrStrategy, HmrStrategyType } from '../hmr/hmr-strategy.ts';
export {
	type DefinedIntegration,
	type DefineIntegrationDefinition,
	defineIntegration,
} from '../plugins/define-integration.ts';
export type { AppTypes, AppTypesContext } from '../plugins/app-types.ts';
export {
	type EcoBuildFilter,
	type EcoBuildTransformFilter,
	type EcoBuildOnLoadArgs,
	type EcoBuildOnLoadResult,
	type EcoBuildOnResolveArgs,
	type EcoBuildOnResolveResult,
	type EcoBuildPlugin,
	type EcoBuildPluginBuilder,
	type EcoBuildResolvedId,
	IntegrationPlugin,
	type IntegrationPluginConfig,
	mergeIntegrationOptions,
	type ServerRequirement,
	type ServeIntegrationDescriptor,
	type StaticExportContext,
	type StaticExportRelease,
} from '../plugins/integration-plugin.ts';
