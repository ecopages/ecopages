import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import { path } from '@ecopages/file-system/path';
import { endsWithExtension } from '../../build/rolldown/asset-module-plugin.ts';
import { IMAGE_EXTENSIONS } from '../../plugins/app-assets.ts';
import {
	isBarePackageImportSpecifier,
	resolveBarePackageBrowserEntry,
	resolveProjectModulePath,
} from '../../plugins/tsconfig-import-resolver.ts';

/**
 * A specifier with a scheme, such as `ecopages:content/posts` or `node:fs`, but not a Windows drive path.
 */
const SCHEME_SPECIFIER = /^[A-Za-z][\w+.-]+:/u;

/** The query and hash of a specifier. */
const SPECIFIER_SUFFIX = /[?#].*$/u;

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
 * A specifier with a scheme names a virtual module (a content collection) that
 * app plugins later in the list serve, so it is left to them and inlined into this single-file
 * transpile; externalizing it would emit an import the browser cannot load.
 * An import of an asset, which a Processor loads as a value (`Processor.loadAsset`), is inlined for the same reason, and
 * makes the file an input of the importer's compile. `assetExtensions` lists the extensions, and the images no Processor
 * loads are left to the build as well, which fails with what to add.
 * When the dev server serves a JSON import as JavaScript, the resolver consumes its `type: 'json'` attribute.
 */
export function createDevTransformExternalizeImportsPlugin(
	rootDir: string,
	assetExtensions: readonly string[] = [],
): EcoBuildPlugin {
	const inlined = endsWithExtension([...assetExtensions, ...IMAGE_EXTENSIONS]);
	return {
		name: 'ecopages-dev-transform-externalize-imports',
		setup(build) {
			build.onResolve({ filter: /.*/u, exclude: SCHEME_SPECIFIER }, (args) => {
				if (!args.importer || inlined.test(args.path.replace(SPECIFIER_SUFFIX, ''))) return undefined;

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
