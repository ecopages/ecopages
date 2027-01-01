import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';

/**
 * Gives `appConfig` the server-modules map of a build that emitted no module, for a test that runs a production
 * browser build without emitting the server modules.
 */
export function useEmptyServerModules(appConfig: EcoPagesAppConfig): EcoPagesAppConfig {
	requireAppRuntime(appConfig).productionServerModules = {
		outdir: path.join(appConfig.rootDir, 'dist', 'server'),
		modules: {},
	};
	return appConfig;
}
