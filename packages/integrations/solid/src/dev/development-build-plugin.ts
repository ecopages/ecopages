import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { ResolverFactory } from 'oxc-resolver';

const SOLID_ENTRIES = ['solid-js', 'solid-js/refresh', '@solidjs/web'];
const SIGNALS_ENTRY = '@solidjs/signals';
const BROWSER_CONDITIONS = ['browser', 'module', 'import', 'default'];

/**
 * The file each entry of Solid resolves to in the browser, with the one it resolves to in development.
 *
 * @param resolveFrom - A folder of this package, which has Solid as a peer.
 */
export function findDevelopmentFiles(resolveFrom: string): Map<string, string> {
	const production = new ResolverFactory({ conditionNames: BROWSER_CONDITIONS });
	const development = production.cloneWithOptions({ conditionNames: ['development', ...BROWSER_CONDITIONS] });
	const files = new Map<string, string>();
	const add = (folder: string, entry: string): string => {
		const [built, developed] = [production, development].map((resolver) => {
			const { path: file, error } = resolver.sync(folder, entry);
			if (!file) throw new Error(`[ecopages] ${entry} has no browser build @ecopages/solid can use: ${error}`);
			return fileSystem.realpath(path.fromNative(file));
		}) as [string, string];
		if (built !== developed) files.set(built, developed);
		return built;
	};
	const [solid] = SOLID_ENTRIES.map((entry) => add(resolveFrom, entry));
	add(path.dirname(solid!), SIGNALS_ENTRY);
	return files;
}

/**
 * Gives the browser Solid's development build, which its refresh runtime needs.
 *
 * @remarks
 * The dev server builds all packages with one list of export conditions, without `development`, since other packages
 * change their behavior with it. So each file of Solid's production build stands for its development one.
 */
export function createDevelopmentBuildPlugin(resolveFrom: string): EcoBuildPlugin {
	return {
		name: 'ecopages-solid-development-build',
		environments: ['browser'],
		setup(build) {
			const files = findDevelopmentFiles(resolveFrom);
			build.onLoad({ filter: /[\\/]node_modules[\\/].*\.js$/ }, ({ path: file }) => {
				const developed = files.get(path.resolve(file));
				return developed === undefined
					? undefined
					: { contents: `export * from ${JSON.stringify(developed)};`, loader: 'js' };
			});
		},
	};
}
