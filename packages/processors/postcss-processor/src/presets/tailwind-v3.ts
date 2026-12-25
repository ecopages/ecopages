/**
 * Tailwind CSS v3 Preset for PostCSS Processor
 * @module @ecopages/postcss-processor/presets/tailwind-v3
 *
 * Install the peer: pnpm add -D tailwindcss@3
 */

import { path } from '@ecopages/file-system/path';
import autoprefixer from 'autoprefixer';
import browserslist from 'browserslist';
import cssnano from 'cssnano';
import postcss from 'postcss';
import { createAppAwarePostcssImport } from '../postcss-import-app-aware.ts';
import { checkTailwindV3Config } from '../tailwind-file-checks.ts';
import tailwindcss from 'tailwindcss';
import tailwindcssNesting from 'tailwindcss/nesting/index.js';
import type { PluginFactoryRecord, PluginsRecord, PostCssProcessorPluginConfig } from '../plugin.ts';

/**
 * Creates a PostCSS processor config preset for Tailwind CSS v3.
 *
 * Features:
 * - Uses classic Tailwind v3 plugin stack
 * - Includes postcss-import, tailwindcss/nesting, tailwindcss, autoprefixer, cssnano
 * - Returns both `plugins` for immediate use and `pluginFactories` so Ecopages
 *   can recreate fresh Tailwind/PostCSS plugin instances on dependency-driven rebuilds
 *
 * @example
 * ```typescript
 * import { postcssProcessorPlugin } from '@ecopages/postcss-processor';
 * import { tailwindV3Preset } from '@ecopages/postcss-processor/presets';
 *
 * // Basic usage
 * postcssProcessorPlugin(tailwindV3Preset())
 *
 * // Extend with additional plugins
 * const preset = tailwindV3Preset();
 * postcssProcessorPlugin({
 *   ...preset,
 *   plugins: { ...preset.plugins, myPlugin: myPlugin() },
 * })
 * ```
 */
export function tailwindV3Preset(): PostCssProcessorPluginConfig {
	const appRoot = path.cwd();

	// Check if browserslist config exists
	const browserslistConfig = browserslist.loadConfig({ path: path.cwd() });
	const autoprefixerOptions = browserslistConfig
		? {}
		: {
				overrideBrowserslist: ['>0.3%', 'not ie 11', 'not dead', 'not op_mini all'],
			};

	const pluginFactories: PluginFactoryRecord = {
		'postcss-import': () => createAppAwarePostcssImport(appRoot),
		'tailwindcss/nesting': () => tailwindcssNesting(),
		tailwindcss: () => postcss([checkTailwindV3Config(appRoot), tailwindcss()]),
		autoprefixer: () => autoprefixer(autoprefixerOptions),
		cssnano: () => cssnano(),
	};

	const plugins: PluginsRecord = Object.fromEntries(
		Object.entries(pluginFactories).map(([name, factory]) => [name, factory()]),
	) as PluginsRecord;

	/**
	 * Keep both forms:
	 * - `plugins` are used immediately by the processor
	 * - `pluginFactories` let the processor recreate fresh plugin instances later
	 */
	return { plugins, pluginFactories };
}
