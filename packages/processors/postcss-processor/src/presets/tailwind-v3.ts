/**
 * Tailwind CSS v3 Preset for PostCSS Processor
 * @module @ecopages/postcss-processor/presets/tailwind-v3
 *
 * Install the peer: pnpm add -D tailwindcss@3
 */

import { path } from '@ecopages/file-system/path';
import cssnano from 'cssnano';
import postcss from 'postcss';
import { createAppAwarePostcssImport } from '../postcss-import-app-aware.ts';
import { checkTailwindV3Config } from '../tailwind-file-checks.ts';
import tailwindcss from 'tailwindcss';
import tailwindcssNesting from 'tailwindcss/nesting/index.js';
import { createPresetPlugins } from '../plugin-list.ts';
import type { PluginFactoryRecord, PostCssProcessorPluginConfig } from '../plugin.ts';
import { createAutoprefixer } from './browser-targets.ts';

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

	const pluginFactories: PluginFactoryRecord = {
		'postcss-import': () => createAppAwarePostcssImport(appRoot),
		'tailwindcss/nesting': () => tailwindcssNesting(),
		tailwindcss: () => postcss([checkTailwindV3Config(appRoot), tailwindcss()]),
		autoprefixer: createAutoprefixer,
		cssnano: () => cssnano(),
	};

	return { plugins: createPresetPlugins(pluginFactories), pluginFactories };
}
