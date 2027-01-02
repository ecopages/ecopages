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
 * plugin, first in the list, names every other module by its real path, as Rolldown does by default. A path an
 * `onResolve` callback chose stays as chosen, as Rolldown keeps it.
 *
 * Rolldown reports an error of a plugin that resolves for this one as an error of this one, and drops its message. The
 * import is therefore left to that plugin, which fails again under its own name. Should it resolve the second time, the
 * module is judged when it loads, as every module is.
 *
 * The content is never read: a denied module loads as an empty one, so no output and no parse error can quote it. The
 * check runs on the whole graph, before tree shaking, so an import is reported whether or not the bundler could remove
 * it. Only a module the build loads counts: a plugin may resolve an import of code the browser does not get, as the walk
 * of a server module does. Its resolve names the importer only of a module with no importer in the graph, such as the
 * script of a Worker. The error has no stack: it is about the app's code, and the dev server sends it to the browser.
 *
 * @param pluginModules - The ids `onResolve` callbacks chose, filled while the build resolves (`BuildModuleRecords`).
 */
export function createDeniedFileGuardPlugin(root: string, pluginModules: ReadonlyMap<string, string>): RolldownPlugin {
	/** What each module id leads to, judged once in a build: its denied name, or the id of its real path. */
	const verdicts = new Map<string, Verdict>();
	/** The module ids each denied file loads as, by its name. */
	const loaded = new Map<string, Set<string>>();
	/** The files that resolved each denied module id, whether or not the build then loaded it. */
	const resolvers = new Map<string, Set<string>>();
	const realManifests = new Map<string, string>();

	const judge = (id: string): Verdict => {
		const known = verdicts.get(id);
		if (known !== undefined) return known;
		const verdict = readVerdict(root, id);
		verdicts.set(id, verdict);
		if (verdict.denied === undefined) verdicts.set(verdict.realId, { realId: verdict.realId });
		return verdict;
	};
	const rememberResolver = (id: string, importer: string | undefined): void => {
		const file = importer === undefined ? undefined : findModuleFile(importer);
		if (file !== undefined) resolvers.set(id, (resolvers.get(id) ?? new Set()).add(file));
	};
	const realManifest = (manifest: string): string => {
		const real = realManifests.get(manifest) ?? toRolldownModuleId(realpathIfPresent(path.fromNative(manifest)));
		realManifests.set(manifest, real);
		return real;
	};

	return {
		name: 'ecopages-denied-file-guard',
		buildStart() {
			verdicts.clear();
			loaded.clear();
			resolvers.clear();
			realManifests.clear();
		},
		async resolveId(specifier, importer, options) {
			let resolved: ResolvedId | null;
			try {
				resolved = await this.resolve(specifier, importer, { ...options, skipSelf: true });
			} catch {
				return null;
			}
			if (!resolved || resolved.external) return resolved;
			const { denied, realId } = judge(resolved.id);
			if (denied !== undefined) rememberResolver(resolved.id, importer);
			if (denied !== undefined || pluginModules.has(resolved.id)) return resolved;
			return {
				...resolved,
				id: realId,
				...(resolved.packageJsonPath ? { packageJsonPath: realManifest(resolved.packageJsonPath) } : {}),
			};
		},
		load(id) {
			const { denied } = judge(id);
			if (denied === undefined) return null;
			loaded.set(denied, (loaded.get(denied) ?? new Set()).add(id));
			return { code: '', moduleType: 'js' };
		},
		buildEnd() {
			if (loaded.size === 0) return;
			const lines = [...loaded].flatMap(([denied, ids]) => {
				const files = new Set(
					[...ids].flatMap((id) => {
						const importers = importingFiles(this, id);
						return importers.length > 0 ? importers : [...(resolvers.get(id) ?? [])];
					}),
				);
				return files.size > 0
					? [...files].map((file) => `${displayAppFile(root, file)} imports ${denied}`)
					: [describeDeniedScript(denied)];
			});
			const error = new Error(formatDeniedBrowserFiles([...new Set(lines)].toSorted()));
			error.stack = undefined;
			throw error;
		},
	};
}

/** What a module id leads to: the name of the denied file ({@link describeDeniedFile}), or the id of its real path. */
type Verdict = { denied?: string; realId: string };

/** The {@link Verdict} of the module `id`, from the one real path of its file. */
function readVerdict(root: string, id: string): Verdict {
	const file = findModuleFile(id);
	if (file === undefined) return { realId: id };
	const realFile = realpathIfPresent(file);
	const denied = describeDeniedFile(root, file, realFile);
	return denied === undefined
		? { realId: `${toRolldownModuleId(realFile)}${id.slice(file.length)}` }
		: { denied, realId: id };
}

/**
 * The file of a module id: all of the id, since a folder's name can hold a `#`, or what comes before its query.
 *
 * @remarks
 * Only an id with a `?` or `#` needs the disk to tell the two apart.
 */
function findModuleFile(id: string): string | undefined {
	const whole = fromRolldownModuleId(id);
	if (!path.isAbsolute(whole)) return undefined;
	return /[?#]/u.test(whole) && !fileSystem.exists(whole) ? fileFromRolldownModuleId(id) : whole;
}

/** The files that import the module `id`. A module a plugin provides is none, and says nothing to who reads the error. */
function importingFiles(context: Pick<PluginContext, 'getModuleInfo'>, id: string): string[] {
	const info = context.getModuleInfo(id);
	const importers = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])];
	return [...new Set(importers.flatMap((importer) => findModuleFile(importer) ?? []))];
}
