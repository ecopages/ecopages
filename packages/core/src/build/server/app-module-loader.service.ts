import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { ProductionBundle } from '../../deployment/production-bundle.ts';
import { recordPageModuleLoad } from '../../diagnostics/request-pipeline-metrics.ts';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { isProductionRuntime } from '../../utils/runtime.ts';
import { importEmittedServerModule } from './emitted-server-module.ts';
import {
	loadProductionServerModules,
	missingProductionServerModuleError,
	productionModuleKey,
} from './server-modules-manifest.ts';

export interface AppModuleLoaderContract {
	importModule<T = unknown>(filePath: string): Promise<T>;
	/** Imports the server module of the source file `sourceKey` names, such as a View Reference's view. */
	importSourceModule<T = unknown>(sourceKey: string): Promise<T>;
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
	/**
	 * The production map key of each module path imported, once per path.
	 *
	 * @remarks
	 * Production edits and moves no file while the process runs, so a path keeps its key, and a request imports
	 * its Page without reading the disk to key it again.
	 */
	private readonly productionKeys = new Map<string, string>();
	/** The file each emitted module resolved to in the bundle, by source key, once per module. */
	private readonly productionOutputs = new Map<string, string>();
	private bundle: ProductionBundle | undefined;

	constructor(appConfig: EcoPagesAppConfig) {
		this.appConfig = appConfig;
	}

	async importSourceModule<T = unknown>(sourceKey: string): Promise<T> {
		if (isProductionRuntime()) return await this.importFromProductionManifest<T>(sourceKey);
		return await this.importModule<T>(requireAppRuntime(this.appConfig).sourceKeys.resolve(sourceKey));
	}

	async importModule<T = unknown>(filePath: string): Promise<T> {
		const runtime = requireAppRuntime(this.appConfig);
		if (isProductionRuntime()) {
			return await this.importFromProductionManifest<T>(this.productionKey(filePath), filePath);
		}
		const owner = findIntegrationForFile(this.appConfig.integrations, filePath);
		if (owner?.compilePageModule) {
			recordPageModuleLoad(runtime.requestPipelineMetrics, 'host-loader');
			return (await owner.compilePageModule(filePath, this.appConfig)) as T;
		}
		if (!runtime.devServerGraph) {
			throw new Error(
				`${toRootRelativePath(this.appConfig.rootDir, path.resolve(filePath))} can only load from a server graph: run the app with ecopages dev, or with ecopages build, then ecopages start.`,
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
	 * `ecopages build`. The module is imported from the file it resolves to in the build output, through links only
	 * while they stay in it ({@link ProductionBundle}), the file `assertProductionDistComplete` checked.
	 */
	private async importFromProductionManifest<T>(sourceKey: string, filePath?: string): Promise<T> {
		const outputPath = this.productionOutput(sourceKey);
		recordPageModuleLoad(requireAppRuntime(this.appConfig).requestPipelineMetrics, 'unified-graph');
		return await importEmittedServerModule<T>(this.appConfig, sourceKey, outputPath, filePath);
	}

	private productionOutput(sourceKey: string): string {
		let outputPath = this.productionOutputs.get(sourceKey);
		if (outputPath !== undefined) return outputPath;
		const manifest = loadProductionServerModules(this.appConfig);
		const relativePath = manifest?.modules[sourceKey];
		if (manifest && relativePath) {
			this.bundle ??= new ProductionBundle(path.dirname(manifest.outdir), this.appConfig.rootDir);
			outputPath = this.bundle.resolve(path.join(manifest.outdir, relativePath), 'server module');
		}
		if (outputPath === undefined) throw missingProductionServerModuleError(sourceKey);
		this.productionOutputs.set(sourceKey, outputPath);
		return outputPath;
	}

	/** The source key of `filePath`, or its path relative to the root to name it when it has none. */
	private productionKey(filePath: string): string {
		let sourceKey = this.productionKeys.get(filePath);
		if (sourceKey === undefined) {
			sourceKey =
				productionModuleKey(requireAppRuntime(this.appConfig).sourceKeys, filePath) ??
				toRootRelativePath(this.appConfig.rootDir, path.resolve(filePath));
			this.productionKeys.set(filePath, sourceKey);
		}
		return sourceKey;
	}
}
