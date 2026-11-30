import { appLogger } from '../global/app-logger.ts';
import { ensureIntegrationRuntimeReady } from '../build/app-build-manifest-runtime.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { StaticExportContext, StaticExportRelease } from './static-export-context.ts';

/**
 * Starts every Integration's static export.
 *
 * @remarks
 * The caller runs this concurrently with planning and the browser-graph prebuild and awaits it before the
 * first page render, the earliest point an export's output (the Lit render worker) is consumed. An Integration
 * whose export throws releases the ones already started before the error propagates.
 */
export async function startStaticExports(
	appConfig: EcoPagesAppConfig,
	context: StaticExportContext,
): Promise<StaticExportRelease[]> {
	const releases: StaticExportRelease[] = [];
	try {
		for (const integration of appConfig.integrations) {
			if (!integration.staticExport) continue;
			await ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });
			const release = await integration.staticExport(context);
			if (release) {
				releases.push(release);
			}
		}
	} catch (error) {
		await releaseStaticExports(releases);
		throw error;
	}
	return releases;
}

/**
 * Releases what the Integrations' static exports started, last started first.
 *
 * @remarks
 * A release that fails is logged and does not stop the others.
 */
export async function releaseStaticExports(releases: readonly StaticExportRelease[]): Promise<void> {
	for (const release of [...releases].reverse()) {
		try {
			await release();
		} catch (error) {
			appLogger.error(
				'Failed to release an Integration after static export:',
				error instanceof Error ? error : new Error(String(error)),
			);
		}
	}
}
