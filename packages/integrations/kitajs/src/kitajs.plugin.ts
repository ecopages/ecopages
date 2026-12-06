import { defineIntegration, type DefinedIntegration } from '@ecopages/core/integration/build';
import { KITAJS_PLUGIN_NAME } from './kitajs.constants.ts';
import { createServeIntegration, type KitajsOptions } from './serve.ts';

export type { KitajsOptions } from './serve.ts';

/**
 * The name of the Kita.js plugin
 */
export const PLUGIN_NAME = KITAJS_PLUGIN_NAME;

export const kitajsPlugin: DefinedIntegration<KitajsOptions> = defineIntegration({
	module: '@ecopages/kitajs/serve',
	createServeIntegration,
	jsxImportSource: '@kitajs/html',
});

/** @deprecated Use {@link kitajsPlugin.Plugin} or {@link kitajsPlugin} instead. */
export const KitaHtmlPlugin = kitajsPlugin.Plugin;
