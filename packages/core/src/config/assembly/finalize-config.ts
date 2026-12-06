import { path } from '@ecopages/file-system/path';
import { isPathInside } from '../../utils/path-containment.ts';
import { fileSystem } from '@ecopages/file-system';
import { createAppRuntime } from './app-runtime.ts';
import { attachBuildRuntime } from './build-runtime.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { collectConfigModuleFiles, toProjectPath } from '../config-module-files.ts';
import type { ConfigModuleSource, EcoPagesUserConfig, FinalizeEcoPagesConfigOptions } from '../user-config-types.ts';
import { findStylesheetProcessor } from '../../plugins/stylesheet-kinds.ts';
import { claimPluginInstances, resolveServeConfig } from './finalize-serve-config.ts';

function indexByName<T extends { name: string }>(kind: string, items: T[] | undefined): Map<string, T> {
	const index = new Map<string, T>();
	for (const item of items ?? []) {
		if (index.has(item.name)) {
			throw new Error(`${kind} with name "${item.name}" already exists`);
		}
		index.set(item.name, item);
	}
	return index;
}

/**
 * Whether `configFilePath` names a config module `ecopages build` emitted rather than a source module: the config of
 * the server graph a production start runs, or a file under `distDir`.
 */
function isEmittedConfigModule(
	configFilePath: string,
	rootDir: string,
	distDir: string,
	serverGraphDir: string | undefined,
): boolean {
	return serverGraphDir !== undefined || isPathInside(path.resolve(configFilePath), path.resolve(rootDir, distDir));
}

/**
 * @remarks
 * Scans only a config module loaded from source. An emitted config ({@link isEmittedConfigModule}) is a bundle
 * that no build cache reads, and an in-memory config has no file to scan.
 */
async function resolveConfigModuleFiles(
	configFilePath: string,
	loadedFromFile: boolean,
	rootDir: string,
	distDir: string,
	source: ConfigModuleSource | undefined,
	serverGraphDir: string | undefined,
): Promise<string[]> {
	if (source) {
		const root = path.resolve(rootDir);
		const realRoot = fileSystem.exists(root) ? fileSystem.realpath(root) : root;
		const projectFiles = source.moduleFiles.flatMap((file) => toProjectPath(file, realRoot, root) ?? []);
		return [...new Set([path.resolve(source.configFile), ...projectFiles])];
	}
	if (
		!loadedFromFile ||
		isEmittedConfigModule(configFilePath, rootDir, distDir, serverGraphDir) ||
		!fileSystem.exists(configFilePath)
	) {
		return [configFilePath];
	}
	return await collectConfigModuleFiles(configFilePath, rootDir);
}

/**
 * Turns an `eco.config.ts` user config into the app config that building and developing an app consume.
 *
 * @remarks
 * {@link loadEcoPagesConfig} and `createApp()` end here. In order, it:
 *
 * 1. resolves the serve data (`resolveServeConfig`): defaults (`baseUrl` falls back to `ECOPAGES_BASE_URL`, which wins at a start from a server graph, then
 *    `http://localhost:3000`), the HTML Pages Integration, and absolute paths, including the semantic `html.*` and
 *    error-page templates,
 * 2. adds the Processors and loaders, and lists the modules a config loaded from source imports,
 * 3. assembles one app runtime on the config and attaches its build runtime: the build adapter, the sealed build
 *    manifest and the build queue.
 *
 * Every call returns a new config; nothing is cached.
 *
 * App code never calls this: it exports `defineConfig(...)` and `createApp()` finalizes it.
 * Workspace packages and tests import it from `@ecopages/core/config`. That subpath is published, but
 * keep this function out of user-facing docs.
 *
 * @throws When `userConfig` is an already finalized config; when Integration names or
 * extensions, or Processor or loader names, repeat; when a semantic
 * template matches more than one extension.
 */
export async function finalizeEcoPagesConfig(
	userConfig: EcoPagesUserConfig,
	options: FinalizeEcoPagesConfigOptions = {},
): Promise<EcoPagesAppConfig> {
	return await claimPluginInstances(userConfig, options.configFilePath, async () => {
		const config = resolveServeConfig(userConfig, options);
		config.processors = indexByName('Processor', userConfig.processors);
		config.loaders = indexByName('Loader', userConfig.loaders);
		findStylesheetProcessor(config.processors.values());
		const { absolutePaths } = config;
		absolutePaths.configModuleFiles = await resolveConfigModuleFiles(
			absolutePaths.configModule ?? absolutePaths.config,
			options.configFilePath !== undefined,
			config.rootDir,
			config.distDir,
			options.source,
			options.serverGraph?.dir,
		);

		createAppRuntime(config, { globalScriptResolution: options.globalScriptResolution });
		attachBuildRuntime(config);
		return config;
	});
}
