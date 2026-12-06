/**
 * What the `ecopages` CLI reads before it starts an app process.
 *
 * @remarks
 * The CLI parent process only plans the launch and spawns the app, which loads the build and config modules
 * itself. This entry keeps the parent off the `build` and `config` barrels, so each command starts without
 * loading the bundler.
 * @module
 */
export {
	ECOPAGES_DEV_RESTART_EXIT_CODE,
	ECOPAGES_DEV_RESTART_REASON_ENV,
	ECOPAGES_DEV_WATCH_ENV,
	getDevEnvFileNames,
	resolveDevelopmentRecoveryWatch,
} from './dev/development-restart.ts';
export { ENTRY_COMMAND_FLAGS, getEntryCommandFlagNames } from './utils/entry-command-flags.ts';
export { ECOPAGES_MODE_ENV } from './utils/parse-cli-args.ts';
export { getEcopagesEnv, isEcopagesEnvEnabled } from './env.ts';
export { EMITTED_ECO_CONFIG_FILENAME, resolveEcoConfigPath } from './config/resolve-eco-config-path.ts';
export {
	assertProductionConfigIdentity,
	assertProductionPlatform,
	resolveProductionDistDir,
	resolveProductionEmittedConfig,
	resolveProductionServerEntry,
} from './build/server-bundle-deploy-manifest.ts';
export { SERVER_BUNDLE_FILENAME } from './utils/resolve-entry-file.ts';
export { resolveEnvServeAddress } from './adapters/shared/runtime/runtime-app-bootstrap.ts';
export { createHostPolicy } from './adapters/shared/http/host-policy.ts';
export { refuseHost, resolveAllowedOrigin } from './adapters/node/request-host.ts';
