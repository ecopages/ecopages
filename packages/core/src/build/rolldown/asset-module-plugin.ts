import { path } from '@ecopages/file-system/path';
import type { RolldownPlugin } from 'rolldown';
import { id as idFilter, include } from 'rolldown/filter';
import { IMAGE_EXTENSIONS, describeUnloadedImage } from '../../plugins/app-assets.ts';
import { projectModuleCandidates } from '../../plugins/tsconfig-import-resolver.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { escapeRegExp } from '../../utils/regex-escaping.ts';
import type { JsonValue } from '../../types/generated-file.ts';
import type { BuildAssets } from '../contracts/build-contracts.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';
import type { WatchFilesByModule } from './rolldown-plugin-bridge.ts';

/** Matches a path or specifier that ends in one of `extensions`, which may have two dots. */
export function endsWithExtension(extensions: readonly string[]): RegExp {
	return new RegExp(`(?:${extensions.map(escapeRegExp).join('|')})$`, 'iu');
}

/** `file` as an error names it: relative to `root` when it is inside. */
function displayPath(root: string, file: string): string {
	return isPathInside(file, root) ? path.relative(root, file) : file;
}

/**
 * Loads the asset files the modules of a build import as values, such as `import plant from './plant.jpg'`: the module
 * that stands for the file exports by default what `assets.load` returns.
 *
 * @remarks
 * These are native plugins of every build, so server and browser builds give an import the same module, as with
 * stylesheets. The module has no side effects, so an import nothing uses leaves no trace in the output.
 *
 * `beforeApp` loads the files of `assets`. `afterApp` fails the import of an image that neither `assets` nor a plugin
 * of the app loaded, with the Processor to add, since Rolldown would parse its bytes as JavaScript.
 *
 * An import that leads to no file and a file that fails to load both fail the build with the file and its importer
 * named. The paths an import could mean join `watchFiles` under the importer, so in development creating the file, or
 * repairing it, builds the importer again.
 *
 * @param root - The folder errors name files relative to, and whose tsconfig resolves aliases.
 * @param assets - The files to load, and the loader; `undefined` when the app loads none.
 * @param watchFiles - Receives the files each importer waits for, by module id.
 */
export function createAssetModulePlugins(
	root: string,
	assets: BuildAssets | undefined,
	watchFiles: WatchFilesByModule,
): { beforeApp: RolldownPlugin; afterApp: RolldownPlugin } {
	const ASSET_ID = endsWithExtension([...new Set([...(assets?.extensions ?? []), ...IMAGE_EXTENSIONS])]);
	const importersByFile = new Map<string, Set<string>>();
	const watch = (importer: string, files: readonly string[]) => {
		watchFiles.set(importer, new Set([...(watchFiles.get(importer) ?? []), ...files]));
	};
	const load = async (id: string, read: (file: string) => Promise<JsonValue>) => {
		const file = fromRolldownModuleId(id);
		try {
			const code = `export default ${JSON.stringify(await read(file))};`;
			return { code, moduleType: 'js', moduleSideEffects: false } as const;
		} catch (error) {
			throw new Error(describeFailure(root, file, [...(importersByFile.get(file) ?? [])], error), {
				cause: error,
			});
		}
	};
	return {
		beforeApp: {
			name: 'ecopages:asset-modules',
			resolveId: {
				filter: [include(idFilter(ASSET_ID))],
				async handler(source, importer, extraOptions) {
					if (!importer) return null;
					const importerFile = fromRolldownModuleId(importer).replace(/[?#].*$/u, '');
					const candidates = projectModuleCandidates(root, importerFile, source).filter((file) =>
						ASSET_ID.test(file),
					);
					watch(importerFile, candidates);
					const resolved = await this.resolve(source, importer, { ...extraOptions, skipSelf: true });
					if (!resolved) {
						throw new Error(
							`Cannot find ${JSON.stringify(source)}, imported by ${displayPath(root, importerFile)}.`,
						);
					}
					if (resolved.external) return resolved;
					const file = fromRolldownModuleId(resolved.id);
					importersByFile.set(file, (importersByFile.get(file) ?? new Set()).add(importerFile));
					return resolved;
				},
			},
			...(assets
				? {
						load: {
							filter: [include(idFilter(endsWithExtension(assets.extensions)))],
							handler: (id: string) =>
								assets.loads(fromRolldownModuleId(id)) ? load(id, assets.load) : null,
						},
					}
				: {}),
		},
		afterApp: {
			name: 'ecopages:unloaded-images',
			load: {
				filter: [include(idFilter(endsWithExtension(IMAGE_EXTENSIONS)))],
				handler: (id: string) => load(id, (file) => Promise.reject(new Error(describeUnloadedImage(file)))),
			},
		},
	};
}

function describeFailure(root: string, file: string, importers: readonly string[], error: unknown): string {
	const importedBy = importers.map((importer) => displayPath(root, importer)).join(', ');
	const reason = error instanceof Error ? error.message : String(error);
	return `Cannot load ${displayPath(root, file)}${importedBy ? `, imported by ${importedBy}` : ''}: ${reason}`;
}
