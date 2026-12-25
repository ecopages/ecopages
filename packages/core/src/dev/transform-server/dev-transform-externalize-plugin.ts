import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import { path } from '@ecopages/file-system/path';
import {
	isBarePackageImportSpecifier,
	resolveBarePackageBrowserEntry,
	resolveProjectModulePath,
} from '../../plugins/tsconfig-import-resolver.ts';

/**
 * A specifier with a scheme, such as `ecopages:images` or `node:fs`, but not a Windows drive path.
 */
export const SCHEME_SPECIFIER = /^[A-Za-z][\w+.-]+:/u;

function resolvesToJson(rootDir: string, importer: string, specifier: string): boolean {
	if (path.isAbsolute(specifier)) return path.extname(specifier) === '.json';
	const filePath = isBarePackageImportSpecifier(specifier, rootDir)
		? resolveBarePackageBrowserEntry(rootDir, specifier, path.dirname(importer))?.path
		: resolveProjectModulePath(rootDir, importer, specifier, { followBarrel: false });
	return filePath !== undefined && path.extname(filePath) === '.json';
}

/**
 * Marks dependency imports as external so Rolldown transpiles only the entry module.
 *
 * @remarks
 * A specifier with a scheme names a virtual module (the image map, a content collection) that
 * app plugins later in the list serve, so it is left to them and inlined into this single-file
 * transpile; externalizing it would emit an import the browser cannot load.
 * When the dev server serves a JSON import as JavaScript, the resolver consumes its `type: 'json'` attribute.
 */
export function createDevTransformExternalizeImportsPlugin(rootDir: string): EcoBuildPlugin {
	return {
		name: 'ecopages-dev-transform-externalize-imports',
		setup(build) {
			build.onResolve({ filter: /.*/u, exclude: SCHEME_SPECIFIER }, (args) => {
				if (!args.importer) {
					return undefined;
				}

				const attributes = args.attributes;
				if (attributes?.type === 'json' && resolvesToJson(rootDir, args.importer, args.path)) {
					const { type: _jsonType, ...otherAttributes } = attributes;
					return { path: args.path, external: true, attributes: otherAttributes };
				}

				return {
					path: args.path,
					external: true,
				};
			});
		},
	};
}
