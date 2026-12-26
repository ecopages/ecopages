import { path } from '@ecopages/file-system/path';
import { ResolverFactory } from 'oxc-resolver';
import { getPackageReach, type PackageReach } from '../../plugins/package-reach.ts';
import { SCRIPT_EXTENSION_ALIASES } from '../../plugins/tsconfig-import-resolver.ts';
import { toPackageRootSpecifier } from '../../plugins/package-specifier.ts';
import { isEcopagesPackageExternal } from '../../utils/ecopages-packages.ts';

/** A module Ecopages compiles: TypeScript or JSX. */
export const COMPILED_SOURCE_FILE = /\.(?:[cm]?ts|tsx|jsx)$/u;

const SCRIPT_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const SCRIPT_EXTENSIONS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'];

/**
 * Answers which modules of a package only a build can load, because of what they load in turn.
 *
 * @remarks
 * A package made for a bundler may import a stylesheet, an image, a TypeScript or JSX file or JSON without an import
 * attribute, or leave out the extension of a path, and no runtime loads any of those. Such a module has to be bundled, and with it every module
 * between it and what the runtime cannot load; the package's other modules can stay installed. A published Ecopages
 * package is not entered, since it stays installed whatever it holds. A `require()` is not followed: CommonJS code
 * finds a path without an extension, and loads no stylesheet outside a bundler.
 *
 * @param conditions - The conditions the build resolves an import with.
 * @param loadedExtensions - The extensions of the stylesheets and assets the build turns into modules.
 */
export function getBuildReach(conditions: readonly string[], loadedExtensions: readonly string[]): PackageReach {
	const conditionNames = [...conditions, 'import'];
	const isLoadedByBuild = (file: string) =>
		COMPILED_SOURCE_FILE.test(file) || loadedExtensions.some((extension) => file.toLowerCase().endsWith(extension));
	return getPackageReach(`build\0${conditionNames.join(',')}\0${loadedExtensions.join(',')}`, () => {
		const mainFields = ['main', 'module'];
		const bundler = new ResolverFactory({
			conditionNames,
			mainFields,
			extensions: SCRIPT_EXTENSIONS,
			extensionAlias: SCRIPT_EXTENSION_ALIASES,
		});
		const runtime = new ResolverFactory({ conditionNames, mainFields, extensions: [] });
		return {
			clearLookups() {
				bundler.clearCache();
				runtime.clearCache();
			},
			follow(importer, { specifier, attributed }) {
				const from = path.dirname(importer);
				const found = bundler.sync(from, specifier).path;
				if (found === undefined) return isLoadedByBuild(specifier) || undefined;
				const file = path.fromNative(found);
				if (isEcopagesPackageExternal(specifier, file)) return undefined;
				if (isLoadedByBuild(file) || (file.endsWith('.json') && !attributed)) return true;
				if (!SCRIPT_FILE.test(file)) return undefined;
				const namesFile = specifier.startsWith('.') || toPackageRootSpecifier(specifier) !== specifier;
				return namesFile && runtime.sync(from, specifier).path === undefined ? true : file;
			},
		};
	});
}
