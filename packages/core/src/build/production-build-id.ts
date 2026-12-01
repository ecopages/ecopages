import { randomUUID } from 'node:crypto';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';

/**
 * Returns the build id for this production export, creating one if needed.
 *
 * @remarks
 * Every production manifest written during one `ecopages build` shares this
 * id so `ecopages start` can refuse a mixed `dist/`. A build that renders from an emitted server graph takes the id
 * the graph was emitted with, since the graph and its `server-modules.json` were written before the app ran.
 */
export function ensureProductionBuildId(appConfig: EcoPagesAppConfig): string {
	const runtime = appConfig.appRuntime;
	if (runtime?.productionBuildId) {
		return runtime.productionBuildId;
	}
	const buildId = runtime?.serverGraph?.buildId ?? randomUUID();
	if (runtime) {
		runtime.productionBuildId = buildId;
	}
	return buildId;
}
