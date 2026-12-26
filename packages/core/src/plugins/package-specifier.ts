/**
 * The path of an installed package's file from its package name on, such as `kit/dist/panel.js`, or `undefined` for a file
 * in no `node_modules` folder.
 */
export function toInstalledModuleSpecifier(file: string): string | undefined {
	const folder = '/node_modules/';
	const start = file.lastIndexOf(folder);
	return start === -1 ? undefined : file.slice(start + folder.length);
}

/**
 * Normalizes bare npm import specifiers to their package root.
 *
 * @example
 * toPackageRootSpecifier('@scope/pkg/sub/file') -> '@scope/pkg'
 * toPackageRootSpecifier('lodash/debounce') -> 'lodash'
 */
export function toPackageRootSpecifier(specifier: string): string {
	if (
		specifier.startsWith('.') ||
		specifier.startsWith('/') ||
		specifier.startsWith('node:') ||
		specifier.includes('://')
	) {
		return specifier;
	}

	if (specifier.startsWith('@')) {
		const [scope, name, ...rest] = specifier.split('/');
		if (!scope || !name) {
			return specifier;
		}

		return rest.length > 0 ? `${scope}/${name}` : specifier;
	}

	const [name] = specifier.split('/');
	return name ?? specifier;
}
