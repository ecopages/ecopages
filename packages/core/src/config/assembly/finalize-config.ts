import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { createAppRuntime } from './app-runtime.ts';
import { attachBuildRuntime } from './build-runtime.ts';
import { setProcessBasePath, setProcessBaseUrl } from '../../utils/base-path.ts';
import { setProcessPageFormat } from '../../utils/page-format.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { collectConfigModuleFiles, toProjectPath } from '../config-module-files.ts';
import type { ConfigModuleSource, EcoPagesUserConfig, FinalizeEcoPagesConfigOptions } from '../user-config-types.ts';
import { findStylesheetProcessor } from '../../plugins/stylesheet-kinds.ts';
import { claimPluginInstances, resolveServeConfig } from './finalize-serve-config.ts';
import { HtmlPagesPlugin } from '../../html-pages/html-pages.plugin.ts';
import type { AnyIntegrationPlugin } from '../../plugins/integration-plugin.ts';

/**
 * Appends the core HTML Pages Integration unless a user Integration owns `.html`.
 *
 * @remarks
 * It goes last so the first-extension fallback for missing semantic templates, and the shell resolution order of
 * existing apps, stay unchanged. The serve projection records it like any other Integration, so a start never adds it.
 */
function withHtmlPagesIntegration(integrations: AnyIntegrationPlugin[]): AnyIntegrationPlugin[] {
	if (integrations.some((integration) => integration.extensions.includes('.html'))) {
		return integrations;
	}

	return [...integrations, new HtmlPagesPlugin()];
}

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
 * @remarks
 * Scans only a config module loaded from a file; an in-memory config has no file to scan.
 */
async function resolveConfigModuleFiles(
	configFilePath: string,
	loadedFromFile: boolean,
	rootDir: string,
	source: ConfigModuleSource | undefined,
): Promise<string[]> {
	if (source) {
		const root = path.resolve(rootDir);
		const realRoot = fileSystem.exists(root) ? fileSystem.realpath(root) : root;
		const projectFiles = source.moduleFiles.flatMap((file) => toProjectPath(file, realRoot, root) ?? []);
		return [...new Set([path.resolve(source.configFile), ...projectFiles])];
	}
	if (!loadedFromFile || !fileSystem.exists(configFilePath)) return [configFilePath];
	return await collectConfigModuleFiles(configFilePath, rootDir);
}

/**
 * Turns an `eco.config.ts` user config into the app config that building and developing an app consume.
 *
 * @remarks
 * {@link loadEcoPagesConfig} and `createApp()` end here. In order, it:
 *
 * 1. appends the HTML Pages Integration, then resolves the serve data (`resolveServeConfig`): defaults (`baseUrl`
 *    falls back to `ECOPAGES_BASE_URL`, then `http://localhost:3000`, which `ecopages dev` replaces with its listening origin), and absolute paths, including the semantic `html.*` and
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
		const config = resolveServeConfig(
			{ ...userConfig, integrations: withHtmlPagesIntegration(userConfig.integrations ?? []) },
			options,
		);
		config.processors = indexByName('Processor', userConfig.processors);
		config.loaders = indexByName('Loader', userConfig.loaders);
		findStylesheetProcessor(config.processors.values());
		const { absolutePaths } = config;
		absolutePaths.configModuleFiles = await resolveConfigModuleFiles(
			absolutePaths.configModule ?? absolutePaths.config,
			options.configFilePath !== undefined,
			config.rootDir,
			options.source,
		);

		setProcessBasePath(config.basePath);
		setProcessBaseUrl(config.baseUrl);
		setProcessPageFormat(config.build.pageFormat);
		createAppRuntime(config, { globalScriptResolution: options.globalScriptResolution });
		attachBuildRuntime(config);
		return config;
	});
}
