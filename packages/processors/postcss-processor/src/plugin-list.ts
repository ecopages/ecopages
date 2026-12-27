import type postcss from 'postcss';
import type { PluginFactoryRecord, PluginsRecord } from './plugin.ts';

/** The plugin each preset factory made for the `plugins` of its preset. */
const presetPlugins = new WeakMap<PluginFactoryRecord[string], postcss.AcceptedPlugin>();

/** Creates the `plugins` of a preset from its factories, so {@link createPluginList} can tell them from the app's. */
export function createPresetPlugins(pluginFactories: PluginFactoryRecord): PluginsRecord {
	return Object.fromEntries(
		Object.entries(pluginFactories).map(([name, factory]) => {
			const plugin = factory();
			presetPlugins.set(factory, plugin);
			return [name, plugin];
		}),
	);
}

/**
 * The plugins to run, in the order of `plugins`, with a new instance of each one that has a factory.
 *
 * @remarks
 * An app extends a preset by spreading its `plugins`, its `pluginFactories` or both, so the two records can differ. A
 * plugin the app put in place of a preset's one is kept, since the preset's factory would bring the old one back, and
 * a preset plugin the app left out of `plugins` stays out. A factory the app added runs after `plugins`.
 */
export function createPluginList(
	plugins: PluginsRecord | undefined,
	pluginFactories: PluginFactoryRecord = {},
): postcss.AcceptedPlugin[] {
	if (!plugins) return Object.values(pluginFactories).map((factory) => factory());

	const configured = Object.entries(plugins).map(([name, plugin]) => {
		const factory = pluginFactories[name];
		if (!factory) return plugin;
		const replaced = presetPlugins.has(factory) && presetPlugins.get(factory) !== plugin;
		return replaced ? plugin : factory();
	});
	const added = Object.entries(pluginFactories)
		.filter(([name, factory]) => !(name in plugins) && !presetPlugins.has(factory))
		.map(([, factory]) => factory());
	return [...configured, ...added];
}
