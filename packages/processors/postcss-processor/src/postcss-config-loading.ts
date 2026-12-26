import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';
import { isDevelopmentRuntime, isEcopagesEnvEnabled } from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import { Logger } from '@ecopages/logger';
import type postcss from 'postcss';
import type { PluginFactoryRecord, PluginsRecord } from './plugin.ts';

const logger = new Logger('[@ecopages/postcss-processor]', {
	debug: isEcopagesEnvEnabled('ECOPAGES_LOGGER_DEBUG'),
});

const CONFIG_EXTENSIONS = ['js', 'cjs', 'mjs', 'ts'] as const;

export type LoadedPostcssConfig = {
	pluginFactories?: PluginFactoryRecord;
	plugins?: PluginsRecord;
};

/** The files that can hold the app's PostCSS config, by precedence. */
export function listPostcssConfigPaths(rootDir: string): string[] {
	return CONFIG_EXTENSIONS.map((extension) => path.resolve(rootDir, `postcss.config.${extension}`));
}

export function findPostcssConfigPath(rootDir: string): string | undefined {
	return listPostcssConfigPaths(rootDir).find((configPath) => fileSystem.exists(configPath));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether PostCSS accepts `value` as a plugin, rather than `value` being the options of one. */
function isPlugin(value: unknown): value is postcss.AcceptedPlugin {
	if (typeof value === 'function') return true;
	return isRecord(value) && ('postcssPlugin' in value || 'postcss' in value || typeof value.process === 'function');
}

/** Returns a factory for the plugin a config names, such as `autoprefixer: {}`, which is resolved from the config. */
function createNamedPluginFactory(configPath: string, name: string, options: unknown): PluginFactoryRecord[string] {
	let plugin: unknown;
	try {
		const loaded: unknown = createRequire(configPath)(name);
		plugin = isRecord(loaded) && 'default' in loaded ? loaded.default : loaded;
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`the plugin "${name}" could not be loaded: ${reason}`, { cause: error });
	}
	if (typeof plugin !== 'function') {
		throw new Error(`"${name}" does not export a function that creates a PostCSS plugin`);
	}
	const hasOptions =
		options !== undefined &&
		options !== null &&
		options !== true &&
		!(isRecord(options) && Object.keys(options).length === 0);
	return () => (hasOptions ? plugin(options) : plugin());
}

const REPLACES_PRESET =
	'A postcss.config in the app root replaces the plugins of the processor options, a preset included. ' +
	"If the file belongs to another tool, move it out of the app root; otherwise export the preset's plugins from it.";

/**
 * Reads the `plugins` and `pluginFactories` of a config export.
 *
 * @remarks
 * `plugins` is a list of plugins, or a record whose values are plugins or, as other tools accept, the options of the
 * plugin the key names, where `false` leaves it out. A plugin given by name gets a factory, so one that keeps state is
 * created again like a preset's. A list has no names to match with `pluginFactories`, so the factories win over it.
 */
function readPostcssConfig(postcssConfig: unknown, configPath: string): LoadedPostcssConfig {
	if (!isRecord(postcssConfig)) {
		throw new Error(`it must export an object, or a function that returns one. ${REPLACES_PRESET}`);
	}

	const pluginFactories = isRecord(postcssConfig.pluginFactories)
		? (postcssConfig.pluginFactories as PluginFactoryRecord)
		: undefined;
	if (Array.isArray(postcssConfig.plugins)) {
		return pluginFactories ? { pluginFactories } : { plugins: Object.fromEntries(postcssConfig.plugins.entries()) };
	}
	if (!isRecord(postcssConfig.plugins)) {
		if (pluginFactories && postcssConfig.plugins === undefined) return { pluginFactories };
		throw new Error(`it must export \`plugins\`, an array or an object. ${REPLACES_PRESET}`);
	}

	const plugins: PluginsRecord = {};
	const factories: PluginFactoryRecord = { ...pluginFactories };
	for (const [name, value] of Object.entries(postcssConfig.plugins)) {
		if (value === false) continue;
		if (isPlugin(value)) {
			plugins[name] = value;
			continue;
		}
		const factory = createNamedPluginFactory(configPath, name, value);
		plugins[name] = factory();
		factories[name] = factory;
	}
	return { plugins, pluginFactories: factories };
}

let configLoads = 0;

/**
 * Imports the config file as it is on disk now.
 *
 * @remarks
 * The runtime keeps a module, or its failure, under its URL, and a CommonJS one under its path, so each load uses a new
 * URL and drops the CommonJS entry. The modules the config imports stay cached, and so can their failure: Bun keeps
 * every failed import, Node one that threw while it ran. In development the error therefore names the restart.
 */
async function importConfig(configPath: string): Promise<unknown> {
	delete createRequire(configPath).cache[path.toNative(configPath)];
	const configUrl = `${path.toFileUrl(configPath)}?load=${++configLoads}`;
	try {
		const configModule = await import(/* @vite-ignore */ configUrl);
		return configModule.default ?? configModule;
	} catch (error) {
		if (!isDevelopmentRuntime()) throw error;
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`${reason}\nIf you fixed this in a file the config imports, restart the development server.`, {
			cause: error,
		});
	}
}

/**
 * Loads the plugins of a PostCSS config file.
 *
 * @remarks
 * A config that is a function gets the `env` and `cwd` other PostCSS loaders pass, `cwd` with the separators of the
 * system, as `import.meta.dirname` and `process.cwd()` have. It gets no `file`, since the plugins are loaded once for
 * every stylesheet.
 *
 * @throws When the file, or a plugin it names, fails to load, or when it exports no plugins: the stylesheets would
 * otherwise be written without the plugins the app configured.
 */
export async function loadPostcssConfigFromFile(configPath: string): Promise<LoadedPostcssConfig> {
	logger.debug(`Loading PostCSS config from: ${configPath}`);
	try {
		const exported = await importConfig(configPath);
		const context = {
			cwd: path.toNative(path.dirname(configPath)),
			env: isDevelopmentRuntime() ? 'development' : 'production',
		};
		return readPostcssConfig(typeof exported === 'function' ? await exported(context) : exported, configPath);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`Failed to load the PostCSS config ${configPath}: ${reason}`, { cause: error });
	}
}
