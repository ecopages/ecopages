/**
 * PostCssProcessorPlugin
 * @module @ecopages/postcss-processor
 */

import {
	isEcopagesEnvEnabled,
	Processor,
	type ProcessorConfig,
	type StylesheetInvalidation,
	type StylesheetTransformResult,
} from '@ecopages/core/processor';
import { Logger } from '@ecopages/logger';
import type postcss from 'postcss';
import { createPluginList } from './plugin-list.ts';
import {
	findPostcssConfigPath,
	listPostcssConfigPaths,
	loadPostcssConfigFromFile,
	type LoadedPostcssConfig,
} from './postcss-config-loading.ts';
import { matchesContentSources, transformWithPostcss, type ContentSources } from './postcss-processor.ts';
import { path } from '@ecopages/file-system/path';

const logger = new Logger('[@ecopages/postcss-processor]', {
	debug: isEcopagesEnvEnabled('ECOPAGES_LOGGER_DEBUG'),
});

/**
 * Record of PostCSS plugins keyed by name
 */
export type PluginsRecord = Record<string, postcss.AcceptedPlugin>;

/**
 * Lazily creates PostCSS plugins.
 *
 * @remarks
 * `invalidateStylesheets` recreates the plugins from these after a template or script changes. Some plugins, including
 * Tailwind, keep internal caches in long-lived plugin instances, so fresh ones are needed to find new classes.
 */
export type PluginFactoryRecord = Record<string, () => postcss.AcceptedPlugin>;

/**
 * Configuration for the PostCSS processor
 */
export interface PostCssProcessorPluginConfig {
	/**
	 * Regex filter to match files to process
	 */
	filter?: RegExp;
	/**
	 * Limits the stylesheets that rebuild when a template or script changes to these; any stylesheet whose content
	 * sources match when unset.
	 *
	 * Use this when only known stylesheets read those files, such as a Tailwind reference file.
	 */
	dependencyEntryPaths?: string[];
	/**
	 * Function to transform the contents of the file.
	 * It can be handy to add a custom header or footer to the file.
	 * Useful for injecting Tailwind v4 `@reference` directives.
	 * @param contents The contents of the file
	 * @param filePath The absolute path to the CSS file being processed
	 * @returns The transformed contents
	 */
	transformInput?: (contents: string | Buffer, filePath: string) => string | Promise<string>;
	/**
	 * Function to transform the output CSS after PostCSS processing.
	 * It can be handy to add a custom header or footer to the processed CSS.
	 * @param css The processed CSS
	 * @returns The transformed CSS
	 */
	transformOutput?: (css: string) => Promise<string> | string;
	/**
	 * The PostCSS plugins to run, in order.
	 *
	 * @remarks
	 * A plugin with a factory of the same name in `pluginFactories` is created by that factory, except one you put in
	 * place of a preset's plugin.
	 */
	plugins?: PluginsRecord;
	/**
	 * Creates the plugins that keep state, such as Tailwind, again after a template or script changes in development.
	 *
	 * @remarks
	 * A factory whose name is not in `plugins` runs after them.
	 */
	pluginFactories?: PluginFactoryRecord;
}

/**
 * PostCssProcessorPlugin
 * A Processor for transforming CSS files.
 */
export class PostCssProcessorPlugin extends Processor<PostCssProcessorPluginConfig> {
	static DEFAULT_OPTIONS: Required<Pick<PostCssProcessorPluginConfig, 'filter'>> = {
		filter: /\.css$/,
	};

	private postcssPluginsLoading?: Promise<void>;
	private postcssPlugins: postcss.AcceptedPlugin[] = [];
	private configuredPlugins: LoadedPostcssConfig = {};
	private contentSources = new Map<string, ContentSources>();

	constructor(
		config: Omit<ProcessorConfig<PostCssProcessorPluginConfig>, 'name'> = {
			options: PostCssProcessorPlugin.DEFAULT_OPTIONS,
		},
	) {
		const filter = config.options?.filter ?? PostCssProcessorPlugin.DEFAULT_OPTIONS.filter;
		super({
			name: 'ecopages-postcss-processor',
			...config,
			capabilities: [
				...(config.capabilities ?? []).filter((capability) => capability.kind !== 'stylesheet'),
				{
					kind: 'stylesheet',
					extensions: ['*.css'],
					filter,
				},
			],
		});
	}

	/**
	 * Adds the app's PostCSS config file to the watched paths.
	 *
	 * @remarks
	 * The file is outside `srcDir`, so without this an edit to it would not reach {@link invalidateStylesheets}.
	 */
	override setContext(appConfig: Parameters<Processor['setContext']>[0]): void {
		super.setContext(appConfig);
		const paths = [...(this.watchConfig?.paths ?? []), ...listPostcssConfigPaths(appConfig.rootDir)];
		this.watchConfig = { ...this.watchConfig, paths: [...new Set(paths)] };
	}

	/**
	 * Recreates the plugins from their factories and names the stylesheets whose content sources include a changed file.
	 *
	 * @remarks
	 * Core calls it only with changed files that are not stylesheets. Tailwind reports what it scans (v4 the project
	 * files git does not ignore, v3 the files its `content` globs name) and `transformStylesheet` keeps that per
	 * stylesheet, so a file Tailwind does not scan, such as a lockfile, rebuilds nothing. A stylesheet that has not
	 * been transformed has no sources yet. Tailwind keeps the class names it found in long-lived plugin instances, so
	 * fresh ones are needed to find new ones. A change to the PostCSS config file loads it again and rebuilds every
	 * stylesheet, so fixing a config that failed to load needs no restart.
	 */
	override invalidateStylesheets(files: readonly string[]): StylesheetInvalidation {
		const configPaths = this.context ? listPostcssConfigPaths(this.context.rootDir) : [];
		if (files.some((file) => configPaths.includes(path.resolve(file)))) {
			this.postcssPluginsLoading = undefined;
			return 'all';
		}
		this.refreshPlugins();
		const entryPaths = this.options?.dependencyEntryPaths?.map((entry) => path.resolve(entry));
		return [...this.contentSources]
			.filter(
				([stylesheet, sources]) =>
					(!entryPaths || entryPaths.includes(stylesheet)) &&
					files.some((file) => matchesContentSources(sources, path.resolve(file))),
			)
			.map(([stylesheet]) => stylesheet);
	}

	/**
	 * @remarks
	 * Core's development stylesheet service prewarms and rebuilds the app's stylesheets; the plugin list loads on the
	 * first transform.
	 */
	async setup(): Promise<void> {}

	private refreshPlugins(): void {
		const { plugins, pluginFactories } = this.configuredPlugins;
		this.postcssPlugins = createPluginList(plugins, pluginFactories);
	}

	/**
	 * Loads the PostCSS plugin list once, on the first stylesheet that needs it.
	 *
	 * @remarks
	 * Config finalization does not load the plugins, so a build that starts before `setup()` and a `setup()` of an
	 * app without stylesheets both work. A stylesheet that waits for a load an edit to the config has replaced waits
	 * for the new one too.
	 */
	private async ensurePostcssPlugins(): Promise<void> {
		let loading: Promise<void>;
		do {
			loading = this.postcssPluginsLoading ??= this.startLoadingPlugins();
			await loading;
		} while (loading !== this.postcssPluginsLoading);
	}

	/**
	 * Starts a load that stores its result, or its failure, only while it is the current one.
	 *
	 * @remarks
	 * A slow load can end after the load of a newer config. A failed current load is dropped, so the next stylesheet
	 * retries.
	 */
	private startLoadingPlugins(): Promise<void> {
		const loading: Promise<void> = this.loadConfiguredPlugins().then(
			(configured) => {
				if (this.postcssPluginsLoading === loading) this.usePlugins(configured);
			},
			(error) => {
				if (this.postcssPluginsLoading !== loading) return;
				this.postcssPluginsLoading = undefined;
				throw error;
			},
		);
		return loading;
	}

	private async loadConfiguredPlugins(): Promise<LoadedPostcssConfig> {
		if (!this.context) {
			throw new Error('Context must be set');
		}

		const configPath = findPostcssConfigPath(this.context.rootDir);
		if (configPath) return loadPostcssConfigFromFile(configPath);
		logger.debug('No PostCSS config file found in root directory.');
		return this.options ?? {};
	}

	private usePlugins(configured: LoadedPostcssConfig): void {
		this.configuredPlugins = configured;
		this.refreshPlugins();
		if (this.postcssPlugins.length === 0) {
			logger.warn(
				'No PostCSS plugins configured. Use a preset like tailwindV3Preset() or tailwindV4Preset(), ' +
					'provide plugins via options, or create a postcss.config file.',
			);
		}
	}

	/**
	 * Runs the configured PostCSS plugins over one stylesheet.
	 *
	 * @param fileAsString CSS content as string
	 * @param filePath File path for resolving relative imports
	 * @returns The processed CSS and the files PostCSS reported reading
	 */
	override async transformStylesheet(fileAsString: string, filePath: string): Promise<StylesheetTransformResult> {
		await this.ensurePostcssPlugins();

		const input = this.options?.transformInput
			? await this.options.transformInput(fileAsString, filePath)
			: fileAsString;

		const { css, dependencies, contentSources } = await transformWithPostcss(input, {
			filePath,
			plugins: this.postcssPlugins,
			transformOutput: this.options?.transformOutput,
		});
		this.contentSources.set(path.resolve(filePath), contentSources);
		return { css, dependencies };
	}
}

export const postcssProcessorPlugin = (config?: PostCssProcessorPluginConfig): PostCssProcessorPlugin => {
	return new PostCssProcessorPlugin({
		options: config,
	});
};
