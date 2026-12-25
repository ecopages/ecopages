import autoprefixer from 'autoprefixer';
import browserslist from 'browserslist';
import type postcss from 'postcss';

const DEFAULT_TARGETS = ['>0.3%', 'not ie 11', 'not dead', 'not op_mini all'];

/**
 * Autoprefixer with the app's Browserslist targets, or the preset's own when the app configures none.
 *
 * @remarks
 * The config is looked up from the folder of each stylesheet, as Autoprefixer does, so the targets do not depend on
 * the folder the command runs in.
 */
export function createAutoprefixer(): postcss.Plugin {
	const configured = autoprefixer() as postcss.Plugin;
	const fallback = autoprefixer({ overrideBrowserslist: DEFAULT_TARGETS }) as postcss.Plugin;
	return {
		postcssPlugin: 'autoprefixer',
		prepare(result) {
			const { from } = result.opts;
			const plugin = browserslist.loadConfig({ path: from }) ? configured : fallback;
			return plugin.prepare?.(result) ?? {};
		},
	};
}
