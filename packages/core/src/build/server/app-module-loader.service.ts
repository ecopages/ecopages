import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { recordPageModuleLoad } from '../../diagnostics/request-pipeline-metrics.ts';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { findSourceKey, resolveSourceKey } from '../../utils/source-key.ts';
import { isProductionRuntime } from '../../utils/runtime.ts';
import { importEmittedServerModule } from '../cache/pages-unified-graph-build.ts';
import {
	loadProductionServerModules,
	matchProductionModuleKey,
	missingProductionServerModuleError,
} from './server-modules-manifest.ts';

export interface AppModuleLoaderContract {
	importModule<T = unknown>(filePath: string): Promise<T>;
}

/**
 * Imports the app's server modules: Pages, Layouts, Endpoints, views and `ssr: true` scripts.
 *
 * @remarks
 * Production imports the module `ecopages build` emitted (`server-modules.json`), and fails, naming `ecopages build`,
 * for a module no build emitted: an app run from source without a build answers its inline handlers only.
 * `ecopages dev` imports the module its dev server graph emitted (`AppRuntime.devServerGraph`). A Page whose
 * Integration compiles its own modules (`compilePageModule`) is compiled in process in development. Nothing else
 * compiles a server module, so a development process without the graph fails, naming the commands that run one.
 */
export class AppModuleLoader implements AppModuleLoaderContract {
	private readonly appConfig: EcoPagesAppConfig;

	constructor(appConfig: EcoPagesAppConfig) {
		this.appConfig = appConfig;
	}

	async importModule<T = unknown>(filePath: string): Promise<T> {
		const runtime = requireAppRuntime(this.appConfig);
		if (isProductionRuntime()) return await this.importFromProductionManifest<T>(filePath);
		const owner = findIntegrationForFile(this.appConfig.integrations, filePath);
		if (owner?.compilePageModule) {
			recordPageModuleLoad(runtime.requestPipelineMetrics, 'host-loader');
			return (await owner.compilePageModule(filePath, this.appConfig)) as T;
		}
		if (!runtime.devServerGraph) {
			throw new Error(
				`${this.relative(filePath)} can only load from a server graph: run the app with ecopages dev, or with ecopages build, then ecopages start.`,
			);
		}
		const loaded = await runtime.devServerGraph.importModule<T>(filePath);
		recordPageModuleLoad(runtime.requestPipelineMetrics, 'unified-graph');
		return loaded;
	}

	/**
	 * Imports a server module `ecopages build` emitted.
	 *
	 * @remarks
	 * Production never compiles: a missing map entry or file is an error that names the source and says to run
	 * `ecopages build`.
	 */
	private async importFromProductionManifest<T>(filePath: string): Promise<T> {
		const manifest = loadProductionServerModules(this.appConfig);
		const sourceKey =
			(manifest && matchProductionModuleKey(this.appConfig.rootDir, filePath, manifest.modules)) ??
			findSourceKey(this.appConfig.rootDir, filePath) ??
			this.relative(filePath);
		const relativePath = manifest?.modules[sourceKey];
		const outputPath = manifest && relativePath ? path.join(manifest.outdir, relativePath) : undefined;
		if (!outputPath || !fileSystem.exists(outputPath)) throw missingProductionServerModuleError(sourceKey);
		recordPageModuleLoad(requireAppRuntime(this.appConfig).requestPipelineMetrics, 'unified-graph');
		return await importEmittedServerModule<T>(
			this.appConfig,
			resolveSourceKey(this.appConfig.rootDir, sourceKey),
			outputPath,
		);
	}

	private relative(filePath: string): string {
		return toRootRelativePath(this.appConfig.rootDir, path.resolve(filePath));
	}
}
