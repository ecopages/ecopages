/**
 * Tailwind CSS v4 Preset for PostCSS Processor
 * @module @ecopages/postcss-processor/presets/tailwind-v4
 *
 * Install the peers: pnpm add -D @tailwindcss/postcss tailwindcss
 */

import tailwindcss from '@tailwindcss/postcss';
import autoprefixer from 'autoprefixer';
import browserslist from 'browserslist';
import cssnano from 'cssnano';
import { path } from '@ecopages/file-system/path';
import postcss from 'postcss';
import postcssNested from 'postcss-nested';
import { createAppAwarePostcssImport, resolveAppRootFromPath } from '../postcss-import-app-aware.ts';
import { checkTailwindV4Files } from '../tailwind-file-checks.ts';
import type { PluginFactoryRecord, PostCssProcessorPluginConfig } from '../plugin.ts';

/**
 * Options for Tailwind v4 preset
 */
export interface TailwindV4PresetOptions {
	/**
	 * Absolute path to the main Tailwind CSS file containing `@import "tailwindcss"`.
	 * Used to calculate relative @reference paths for CSS files using @apply.
	 */
	referencePath: string;
}

/**
 * Adds `@reference` after the `@charset`, `@layer` and `@import` statements that open the stylesheet.
 *
 * @remarks
 * `postcss-import` inlines an `@import` only when every statement before it is an `@import`, a `@charset` or an empty
 * `@layer`, so a `@reference` placed first would leave the stylesheet's imports unresolved. PostCSS counts offsets
 * after a leading byte order mark, so the mark is set aside while the stylesheet is cut.
 */
function insertReference(css: string, referencePath: string): string {
	const statement = `@reference "${referencePath}";`;
	const bom = css.startsWith('\uFEFF') ? '\uFEFF' : '';
	const body = css.slice(bom.length);
	let end = 0;
	for (const node of postcss.parse(body).nodes) {
		const isLeading =
			node.type === 'comment' ||
			(node.type === 'atrule' &&
				(node.name === 'charset' || node.name === 'import' || (node.name === 'layer' && !node.nodes)));
		if (!isLeading) break;
		end = node.source?.end ? node.source.end.offset : end;
	}
	if (end === 0) return `${bom}${statement}\n\n${body}`;
	return `${bom}${body.slice(0, end)}\n${statement}${body.slice(end)}`;
}

/**
 * Creates a PostCSS processor config preset for Tailwind CSS v4.
 *
 * Features:
 * - Uses `@tailwindcss/postcss` plugin (v4)
 * - Automatically injects `@reference` headers for `@apply` support
 * - Includes cssnano for CSS minification
 * - Returns both `plugins` for immediate use and `pluginFactories` so Ecopages
 *   can recreate fresh Tailwind/PostCSS plugin instances on dependency-driven rebuilds
 *
 * @example
 * ```typescript
 * import { postcssProcessorPlugin } from '@ecopages/postcss-processor';
 * import { tailwindV4Preset } from '@ecopages/postcss-processor/presets';
 *
 * // Basic usage
 * postcssProcessorPlugin(tailwindV4Preset({
 *   referencePath: path.resolve(import.meta.dirname, 'src/styles/tailwind.css'),
 * }))
 *
 * // Extend with additional plugins
 * const preset = tailwindV4Preset({ referencePath });
 * postcssProcessorPlugin({
 *   ...preset,
 *   plugins: { ...preset.plugins, myPlugin: myPlugin() },
 * })
 * ```
 */
export function tailwindV4Preset(options: TailwindV4PresetOptions): PostCssProcessorPluginConfig {
	const { referencePath } = options;
	const appRoot = resolveAppRootFromPath(referencePath);

	// Check if browserslist config exists
	const browserslistConfig = browserslist.loadConfig({ path: path.cwd() });
	const autoprefixerOptions = browserslistConfig
		? {}
		: {
				overrideBrowserslist: ['>0.3%', 'not ie 11', 'not dead', 'not op_mini all'],
			};

	const createTailwindPlugin = (): postcss.AcceptedPlugin => {
		return postcss([
			checkTailwindV4Files(appRoot),
			tailwindcss({ optimize: false }) as unknown as postcss.AcceptedPlugin,
		]);
	};

	const pluginFactories: PluginFactoryRecord = {
		'postcss-import': () => createAppAwarePostcssImport(appRoot),
		'postcss-nested': () => postcssNested(),
		'@tailwindcss/postcss': createTailwindPlugin,
		autoprefixer: () => autoprefixer(autoprefixerOptions),
		cssnano: () => cssnano(),
	};

	return {
		dependencyEntryPaths: [referencePath],
		/**
		 * Instantiate the initial plugin list for the active processor instance.
		 * Fresh instances can later be recreated from `pluginFactories`.
		 */
		plugins: Object.fromEntries(Object.entries(pluginFactories).map(([name, factory]) => [name, factory()])),
		pluginFactories,
		transformInput: async (contents: string | Buffer, filePath: string): Promise<string> => {
			const css = contents instanceof Buffer ? contents.toString('utf-8') : (contents as string);
			const normalizedFilePath = path.resolve(filePath);
			const normalizedReferencePath = path.resolve(referencePath);

			/** Skip transformation for the main tailwind entry file */
			if (normalizedFilePath === normalizedReferencePath) {
				return css;
			}

			/** Skip if file already has an @reference directive */
			if (/^\s*@reference\s+/m.test(css)) {
				return css;
			}

			/** Skip if file already imports the referencePath */
			if (
				css.includes(`@import '${normalizedReferencePath}'`) ||
				css.includes(`@import "${normalizedReferencePath}"`)
			) {
				return css;
			}

			/**
			 * Replace `@import 'tailwindcss'` with an import to the referencePath.
			 * This ensures custom theme variables are available for @apply directives.
			 */
			const tailwindImportPattern = /^@import\s+['"]tailwindcss(?:\/[^'"]*)?['"];?\s*$/m;
			if (tailwindImportPattern.test(css)) {
				return css.replace(tailwindImportPattern, `@import '${normalizedReferencePath}';`);
			}

			/** If file uses @apply but has no tailwind import, add @reference */
			if (css.includes('@apply')) {
				return insertReference(css, normalizedReferencePath);
			}

			return css;
		},
	};
}
