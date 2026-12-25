import type { InputOptions, PluginContext, ResolvedId, RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	describeDeniedFile,
	describeDeniedScript,
	displayAppFile,
	formatDeniedBrowserFiles,
} from '../../utils/denied-browser-files.ts';
import { realpathIfPresent } from '../../utils/realpath-if-present.ts';
import { fileFromRolldownModuleId, fromRolldownModuleId, toRolldownModuleId } from './rolldown-module-id.ts';

/**
 * What a build with {@link createDeniedFileGuardPlugin} resolves with: Rolldown keeps links, and the plugin follows
 * them after it judged the name.
 */
export const DENIED_FILE_GUARD_RESOLVE_OPTIONS = { symlinks: false } as const satisfies InputOptions['resolve'];

/**
 * Fails a browser build that would hold a denied file (`isDeniedFile`), reached directly, through a package or through
 * a link, and names every import of one in one error.
 *
 * @remarks
 * It judges the file Rolldown itself resolved, so no import can lead anywhere the plugin did not look. The path has to
 * be the one before links are followed, since the real path of a `.env.json` that links to `env/production.json` does
 * not say what the file is. The build therefore resolves with {@link DENIED_FILE_GUARD_RESOLVE_OPTIONS}, and this
 * plugin, first in the list, names every other module by its real path, as Rolldown does by default.
 *
 * Rolldown reports an error of a plugin that resolves for this one as an error of this one, and drops its message. The
 * import is therefore left to that plugin, which fails again under its own name.
 *
 * The content is never read: a denied module loads as an empty one, so no output and no parse error can quote it. The
 * check runs on the whole graph, before tree shaking, so an import is reported whether or not the bundler could remove
 * it. The error has no stack: it is about the app's code, and the dev server sends it to the browser.
 */
export function createDeniedFileGuardPlugin(root: string): RolldownPlugin {
	/** The name of each denied module, by module id. */
	const deniedModules = new Map<string, string>();

	return {
		name: 'ecopages-denied-file-guard',
		buildStart() {
			deniedModules.clear();
		},
		async resolveId(specifier, importer, options) {
			let resolved: ResolvedId | null;
			try {
				resolved = await this.resolve(specifier, importer, { ...options, skipSelf: true });
			} catch {
				return null;
			}
			if (!resolved || resolved.external) return resolved;
			const file = findModuleFile(resolved.id);
			if (file === undefined) return resolved;
			const denied = describeDeniedFile(root, file);
			if (denied !== undefined) {
				deniedModules.set(resolved.id, denied);
				return resolved;
			}
			const suffix = resolved.id.slice(file.length);
			return {
				...resolved,
				id: `${toRolldownModuleId(realpathIfPresent(file))}${suffix}`,
				...(resolved.packageJsonPath
					? {
							packageJsonPath: toRolldownModuleId(
								realpathIfPresent(path.fromNative(resolved.packageJsonPath)),
							),
						}
					: {}),
			};
		},
		load(id) {
			return deniedModules.has(id) ? { code: '', moduleType: 'js' } : null;
		},
		buildEnd() {
			if (deniedModules.size === 0) return;
			const uses = [...deniedModules].flatMap(([id, denied]) => {
				const importers = importingFiles(this, id);
				return importers.length > 0
					? importers.map((importer) => `${displayAppFile(root, importer)} imports ${denied}`)
					: [describeDeniedScript(denied)];
			});
			const error = new Error(formatDeniedBrowserFiles(uses.toSorted()));
			error.stack = undefined;
			throw error;
		},
	};
}

/** The file of a module id: all of the id, since a folder's name can hold a `#`, or what comes before its query. */
function findModuleFile(id: string): string | undefined {
	const whole = fromRolldownModuleId(id);
	return path.isAbsolute(whole) && fileSystem.exists(whole) ? whole : fileFromRolldownModuleId(id);
}

/** The files that import the module `id`. A module a plugin provides is none, and says nothing to who reads the error. */
function importingFiles(context: Pick<PluginContext, 'getModuleInfo'>, id: string): string[] {
	const info = context.getModuleInfo(id);
	const importers = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])];
	return [...new Set(importers.flatMap((importer) => fileFromRolldownModuleId(importer) ?? []))];
}
