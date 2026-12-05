import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { EcoPageComponent, ViewLoader } from '../../types/contracts.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';

/**
 * The loader of the view a View Reference names by its source key.
 *
 * @remarks
 * It imports through the app module loader by the key. Its `filePath` is the view's file when this process can
 * locate it; `ecopages start` does not locate a view of a package it never compiled, which renders as a view
 * without a file.
 */
export function createViewLoaderFromSourceKey<P = Record<string, unknown>>(
	appConfig: EcoPagesAppConfig,
	sourceKey: string,
): ViewLoader<P> {
	const runtime = requireAppRuntime(appConfig);
	const loader: ViewLoader<P> = async () =>
		await runtime.moduleLoader.importSourceModule<{ default: EcoPageComponent<P> }>(sourceKey);
	const filePath = runtime.sourceKeys.locate(sourceKey);
	if (filePath !== undefined) loader.filePath = filePath;
	return loader;
}
