import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';

function reviveCompiledPageModuleFromDisk(appConfig: EcoPagesAppConfig, filePath: string, outputPath: string): unknown {
	const revive = findIntegrationForFile(appConfig.integrations, path.normalize(filePath))?.serveIntegration
		.reviveCompiledPageModule;
	if (!revive) {
		throw new Error(`No reviveCompiledPageModule implementation for ${filePath}`);
	}
	return revive(fileSystem.readFileSync(outputPath).toString(), {
		rootDir: appConfig.rootDir,
		filePath,
	});
}

/**
 * Imports the module emitted at `outputPath` for the source `sourceKey` names.
 *
 * @remarks
 * A module an Integration revives, an HTML Page, names its source file: `filePath` when the caller imports a file,
 * otherwise the file `sourceKey` resolves to. A production start passes the file, since a key the build recorded for a
 * source folder outside the root resolves to no folder there.
 */
export async function importEmittedServerModule<T>(
	appConfig: EcoPagesAppConfig,
	sourceKey: string,
	outputPath: string,
	filePath?: string,
): Promise<T> {
	const owner = findIntegrationForFile(appConfig.integrations, sourceKey);
	if (owner?.serveIntegration.reviveCompiledPageModule) {
		const sourceFile = filePath ?? requireAppRuntime(appConfig).sourceKeys.resolve(sourceKey);
		return reviveCompiledPageModuleFromDisk(appConfig, sourceFile, outputPath) as T;
	}
	return (await import(/* @vite-ignore */ path.toFileUrl(outputPath).href)) as T;
}
