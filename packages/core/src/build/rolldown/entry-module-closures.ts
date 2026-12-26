import type { RolldownPlugin } from 'rolldown';
import { path } from '@ecopages/file-system/path';
import type { BuildDependencyGraph } from '../build-adapter.ts';
import { resolveBuildEntryPath } from '../build-graph.ts';
import { moduleVariantFile } from '../module-variant.ts';
import type { BuildModuleRecords } from './rolldown-plugin-bridge.ts';
import { fileFromRolldownModuleId, fromRolldownModuleId, isRootRelativeUrlId } from './rolldown-module-id.ts';

/**
 * The path an entry's closure lists a module id of the build under.
 *
 * @remarks
 * A module id that Rolldown knows and that is absolute resolves against `root`, so one file has one spelling. A
 * root-relative URL such as the `/assets/vendors/` entry a plugin leaves an import at is no file: Windows takes it
 * for an absolute path and `path.resolve` would put it on the drive of `root`, so the URL could no longer be found
 * in the closure. A module whose id has a query is listed under its file, so an edit of that file reaches it. `windows`
 * defaults to the host and is a parameter for tests.
 */
export function normalizeClosureModuleId(
	id: string,
	{ known, root, windows = process.platform === 'win32' }: { known: boolean; root: string; windows?: boolean },
): string {
	if (id.startsWith('\0') || !known || !path.isAbsolute(id) || isRootRelativeUrlId(id, windows)) {
		return moduleVariantFile(fromRolldownModuleId(id));
	}
	return resolveBuildEntryPath(id.replace(/\?.*$/, ''), root);
}

/**
 * @remarks
 * Source dependencies come from the module graph before emission can inline or
 * remove modules. An entry is listed under its file, so the variants of one file share a closure. External ids are retained as leaves for local file hashing.
 * The files a plugin declared with `addWatchFile` for a module join the closure
 * of every entry that holds that module. An entry whose module Rolldown detected
 * as CommonJS is also listed in `commonJsEntrypoints`. Each module of a closure that
 * a plugin provides, by `module()` or `onResolve`, is listed in `pluginModules`.
 *
 * A build that fails has no closures, so each file it read joins `watchFiles`.
 */
export function createEntryModuleClosuresPlugin(
	graph: BuildDependencyGraph,
	root: string,
	{ watchFiles, pluginModules }: BuildModuleRecords,
): RolldownPlugin {
	return {
		name: 'ecopages-entry-module-closures',
		buildEnd(error) {
			if (!error) return;
			for (const id of this.getModuleIds()) {
				const file = fileFromRolldownModuleId(id);
				if (!file || file.includes('/node_modules/')) continue;
				watchFiles.set(file, new Set([...(watchFiles.get(file) ?? []), file]));
			}
		},
		generateBundle() {
			const ids = new Set(this.getModuleIds());
			const infoById = new Map([...ids].map((id) => [id, this.getModuleInfo(id)]));
			const normalizedIds = new Map(
				[...ids].map((id) => [
					id,
					id.startsWith('file:')
						? path.fromFileUrl(id)
						: normalizeClosureModuleId(id, { known: Boolean(infoById.get(id)), root }),
				]),
			);
			for (const id of ids) {
				const entryInfo = infoById.get(id);
				if (!entryInfo?.isEntry) continue;
				const entryPath = resolveBuildEntryPath(moduleVariantFile(id), root);
				const commonJsEntrypoints = (graph.commonJsEntrypoints ??= []);
				if (entryInfo.inputFormat === 'cjs' && !commonJsEntrypoints.includes(entryPath)) {
					commonJsEntrypoints.push(entryPath);
				}
				const closure = new Set([id]);
				for (const moduleId of closure) {
					const info = infoById.get(moduleId);
					if (!info) continue;
					for (const imported of [...info.importedIds, ...info.dynamicallyImportedIds]) closure.add(imported);
				}
				const modules = [...closure].map((moduleId) => {
					const normalized =
						normalizedIds.get(moduleId) ??
						(moduleId.startsWith('file:')
							? path.fromFileUrl(moduleId)
							: moduleVariantFile(fromRolldownModuleId(moduleId)));
					const plugin = pluginModules.get(moduleId);
					if (plugin) (graph.pluginModules ??= {})[normalized] = plugin;
					return normalized;
				});
				const declared = [...closure].flatMap((moduleId) => [
					...(watchFiles.get(fromRolldownModuleId(moduleId)) ?? []),
				]);
				graph.entrypoints[entryPath] = [
					...new Set([...(graph.entrypoints[entryPath] ?? []), ...modules, ...declared]),
				];
			}
		},
	};
}
