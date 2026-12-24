import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../../../config/internal-types.ts';
import { isProductionRuntime } from '../../../../utils/runtime.ts';

/**
 * Records in development that the app's CSS read `files`, so an edit to one in a linked package restarts the server.
 *
 * @remarks
 * A file is recorded by its real path, the one the Project Watcher reports for a linked package. Call it before the
 * work that can fail on the files, so the edit that fixes one is noticed too.
 */
export function recordStylesheetReads(appConfig: EcoPagesAppConfig, files: readonly string[]): void {
	const index = appConfig.appRuntime?.build?.buildInputIndex;
	if (!index || isProductionRuntime()) return;
	for (const file of files) index.recordWatchPath(fileSystem.exists(file) ? fileSystem.realpath(file) : file);
}
