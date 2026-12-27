import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { ModuleInfo, PluginContext, RolldownPlugin } from 'rolldown';
import { code as codeFilter, id as idFilter, include } from 'rolldown/filter';
import {
	collectStaticImports,
	createUndeliverableCssModuleError,
	createUndeliverablePackageCssModuleError,
	createUndeliverablePackageStylesheetError,
	hasDiscoveryRecord,
} from '../../plugins/component-import-discovery.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { isGeneratedFileModule, matchRoleSuffix } from '../../utils/file-roles.ts';
import { PLAIN_CSS_KINDS } from '../../plugins/stylesheet-kinds.ts';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { escapeRegExp } from '../../utils/regex-escaping.ts';
import { toStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';
import type { BuildStylesheets } from '../contracts/build-contracts.ts';
import { fromRolldownModuleId, toRolldownModuleId } from './rolldown-module-id.ts';
import type { WatchFilesByModule } from './rolldown-plugin-bridge.ts';

const SIDE_EFFECT_QUERY = '?ecopages-stylesheet-side-effect';

/** Plain CSS, default-exported as written: the stylesheets of a build request that names none. */
const PLAIN_CSS_STYLESHEETS: BuildStylesheets = {
	extensions: PLAIN_CSS_KINDS.extensions,
	isCssModule: PLAIN_CSS_KINDS.isCssModule,
	compileModule: async (file) => ({ code: toStylesheetModule(await fileSystem.readFile(file)) }),
};

/**
 * The specifiers of stylesheets `code` imports only for their side effects, as in `import './card.css'`.
 *
 * @remarks
 * A module that does not parse, such as one another plugin has not finished compiling, lists none, so its
 * stylesheet imports compile: the safe choice, since an unused default export is dropped from the output.
 */
function collectSideEffectStylesheetImports(
	code: string,
	id: string,
	isStylesheet: (specifier: string) => boolean,
): Set<string> {
	const file = fromRolldownModuleId(id).replace(/[?#].*$/u, '');
	let imports: ReturnType<typeof collectStaticImports>;
	try {
		imports = collectStaticImports(parseModuleSource(file, code, { sourceType: 'module' }).program);
	} catch {
		return new Set();
	}
	const stylesheetImports = imports.filter((entry) => isStylesheet(entry.source));
	const bound = new Set(stylesheetImports.filter((entry) => !entry.sideEffectOnly).map((entry) => entry.source));
	return new Set(
		stylesheetImports
			.filter((entry) => entry.sideEffectOnly && !bound.has(entry.source))
			.map((entry) => entry.source),
	);
}

/**
 * The entries that reach the module `start`, a Rolldown module id, itself included; no module means no entry. One of
 * `exposedModules` is none: the entries that load it on demand are.
 */
function entriesReaching(
	context: Pick<PluginContext, 'getModuleInfo'>,
	start: string | undefined,
	exposedModules: ReadonlySet<string>,
): ModuleInfo[] {
	const seen = new Set<string>();
	const pending = start === undefined ? [] : [start];
	const entries: ModuleInfo[] = [];
	for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
		if (seen.has(id)) continue;
		seen.add(id);
		const info = context.getModuleInfo(id);
		if (!info) continue;
		if (info.isEntry && !exposedModules.has(id)) entries.push(info);
		pending.push(...info.importers, ...info.dynamicImporters);
	}
	return entries;
}

/**
 * Each module id of the build by the file it names, in the form of {@link fromRolldownModuleId}.
 *
 * @remarks
 * A `resolveId` hook may receive its importer with forward slashes on Windows, while Rolldown keys the module by its
 * own id, with backslashes, so the importer is looked up by the file it names.
 */
function moduleIdsByFile(context: Pick<PluginContext, 'getModuleIds'>): Map<string, string> {
	const ids = new Map<string, string>();
	for (const id of context.getModuleIds()) ids.set(fromRolldownModuleId(id), id);
	return ids;
}

/**
 * Builds the Rolldown plugin that gives every stylesheet import of a build one module shape, in server builds and
 * browser bundles alike.
 *
 * @remarks
 * - A binding import (`import styles from './card.css'`) loads the module `stylesheets.compileModule` returns: the
 *   processed CSS as its default export.
 * - A side-effect import (`import './card.css'`) loads an empty module. The component meta transform removes the side
 *   effect imports of app modules, whose CSS reaches the Page as a Dependency, so the ones left come from packages.
 *
 * Its `transform` runs after every other plugin's, so it reads each module as Rolldown parses it, and lists the side
 * effect stylesheet imports there. A side-effect import resolves through the other plugins first and keeps their
 * result when it is external, so a build that externalizes its imports, such as the dev transform server's, keeps
 * doing so; its id gets a query, so the same file imported with a binding stays a separate, compiled module.
 *
 * A package module's own CSS Module import fails a build when no declaration reaches the module, since its CSS would
 * never reach a Page, unless `stylesheets.reportUndeliverable` takes the error. The same goes for a stylesheet a
 * package module imports for its side effects. Neither does when only endpoint files, Generated Files and the server
 * entry reach the importer: they render no document, so the module loads without its CSS.
 *
 * The files a compiled stylesheet inlined are declared with `addWatchFile` and recorded in `watchFiles` under its
 * module, so they join the module closure of every entry that imports it.
 *
 * A stylesheet reaches a Page when it is in `build.deliveredStylesheets`, or, without that list, when the discovery
 * records of this process reached it or its importer. With `build.deliveredStylesheetsByEntry`, the check runs at
 * the end of the build, against each entry that reaches the importer: every one must deliver it.
 *
 * @param build - The build's root, the stylesheets its Pages deliver, the modules that are entries only because an
 * import of them is exposed and, for a server graph, its server entry; a module under `node_modules` or outside the
 * root is a package.
 * @param stylesheets - The stylesheet extensions and the compiler; defaults to plain `.css` exported as written.
 * @param watchFiles - Receives the files each compiled stylesheet inlined, by module id.
 */
export function createStylesheetModulePlugin(
	build: {
		root: string;
		deliveredStylesheets?: readonly string[];
		deliveredStylesheetsByEntry?: Readonly<Record<string, readonly string[]>>;
		serverEntry?: string;
		exposedModules?: ReadonlySet<string>;
	},
	stylesheets: BuildStylesheets | undefined,
	watchFiles: WatchFilesByModule,
): RolldownPlugin {
	const compiler = stylesheets ?? PLAIN_CSS_STYLESHEETS;
	const extensionPattern = compiler.extensions.map(escapeRegExp).join('|');
	const STYLESHEET_ID = new RegExp(`(?:${extensionPattern})$`, 'iu');
	const SIDE_EFFECT_ID = new RegExp(`(?:${extensionPattern})${escapeRegExp(SIDE_EFFECT_QUERY)}$`, 'iu');
	const isCssModule = compiler.isCssModule ?? PLAIN_CSS_KINDS.isCssModule;
	const STYLESHEET_REFERENCE = new RegExp(`(?:${extensionPattern})['"]`, 'iu');
	const isStylesheet = (specifier: string) => STYLESHEET_ID.test(specifier);
	const sideEffectImportsByImporter = new Map<string, Set<string>>();
	const appRoot = fileSystem.exists(build.root) ? path.fromNative(fileSystem.realpath(build.root)) : build.root;

	const checks: Array<{ importer: string; cssFile?: string; fromPackage: boolean; error: Error }> = [];
	const canonical = (file: string) => (fileSystem.exists(file) ? path.fromNative(fileSystem.realpath(file)) : file);
	const delivered = build.deliveredStylesheets ? new Set(build.deliveredStylesheets.map(canonical)) : undefined;
	const deliveredByEntry = build.deliveredStylesheetsByEntry
		? new Map(
				Object.entries(build.deliveredStylesheetsByEntry).map(([entry, list]) => [
					canonical(entry),
					new Set(list.map(canonical)),
				]),
			)
		: undefined;
	const serverEntry = build.serverEntry === undefined ? undefined : canonical(build.serverEntry);
	let requestedEntries = new Set<string>();
	const rendersNoDocument = (file: string) =>
		matchRoleSuffix(file)?.role === 'api' || isGeneratedFileModule(file) || canonical(file) === serverEntry;
	/**
	 * Whether only modules that render no document reach the importer of `entries`.
	 *
	 * @remarks
	 * A build that preserves modules marks each one as an entry, so only those it was asked to build, or that nothing
	 * imports, such as a view behind a View Reference, say what reaches the importer.
	 */
	const reachesNoDocument = (entries: readonly ModuleInfo[]) => {
		const roots = entries
			.map(({ id, importers, dynamicImporters }) => ({
				file: fromRolldownModuleId(id),
				isImported: importers.length + dynamicImporters.length > 0,
			}))
			.filter(({ file, isImported }) => !isImported || requestedEntries.has(canonical(file)));
		return roots.length > 0 && roots.every(({ file }) => rendersNoDocument(file));
	};
	const everyEntryDelivers = (entries: readonly ModuleInfo[], cssFile: string) =>
		entries.length > 0 &&
		entries.every(({ id }) =>
			(deliveredByEntry?.get(canonical(fromRolldownModuleId(id))) ?? delivered)?.has(cssFile),
		);
	const reachesPage = (importerFile: string, cssFile: string | undefined) =>
		delivered
			? cssFile !== undefined && delivered.has(canonical(cssFile))
			: hasDiscoveryRecord(build.root, importerFile) ||
				(cssFile !== undefined && hasDiscoveryRecord(build.root, cssFile));

	const report = (error: Error, importerFile: string, cssFile: string | undefined) => {
		if (!compiler.reportUndeliverable) throw error;
		compiler.reportUndeliverable(error, {
			importer: importerFile,
			stylesheet: cssFile && canonical(cssFile),
			reachesPage: () => reachesPage(importerFile, cssFile),
		});
	};

	const checkCssModule = async (
		context: { resolve: PluginContext['resolve'] },
		importer: string,
		source: string,
		extraOptions: Parameters<PluginContext['resolve']>[2],
	) => {
		const importerFile = fromRolldownModuleId(importer).replace(/[?#].*$/u, '');
		const fromPackage = importerFile.includes('/node_modules/') || !isPathInside(importerFile, appRoot);
		const resolved = await context.resolve(source, importer, { ...extraOptions, skipSelf: true });
		const cssFile =
			resolved && !resolved.external ? fromRolldownModuleId(resolved.id).replace(/[?#].*$/u, '') : undefined;
		const error = fromPackage
			? createUndeliverablePackageCssModuleError(appRoot, importerFile, source)
			: createUndeliverableCssModuleError(appRoot, importerFile, source);
		if (deliveredByEntry || cssFile || fromPackage) checks.push({ importer, cssFile, fromPackage, error });
	};

	return {
		name: 'ecopages:stylesheet-modules',
		transform: {
			order: 'post',
			filter: [include(codeFilter(STYLESHEET_REFERENCE))],
			handler(code, id) {
				sideEffectImportsByImporter.set(id, collectSideEffectStylesheetImports(code, id, isStylesheet));
				return null;
			},
		},
		buildStart({ input }) {
			requestedEntries = new Set(Object.values(input).map(canonical));
		},
		buildEnd() {
			if (checks.length === 0) return;
			const idsByFile = moduleIdsByFile(this);
			for (const { importer, cssFile, fromPackage, error } of checks) {
				const file = fromRolldownModuleId(importer);
				const entries = entriesReaching(this, idsByFile.get(file), build.exposedModules ?? new Set());
				if (fromPackage && reachesNoDocument(entries)) continue;
				const importerFile = file.replace(/[?#].*$/u, '');
				const isDelivered = deliveredByEntry
					? cssFile !== undefined && everyEntryDelivers(entries, canonical(cssFile))
					: reachesPage(importerFile, cssFile);
				if (!isDelivered) report(error, importerFile, cssFile);
			}
		},
		resolveId: {
			filter: [include(idFilter(STYLESHEET_ID))],
			async handler(source, importer, extraOptions) {
				if (!importer) return null;
				if (!sideEffectImportsByImporter.get(importer)?.has(source)) {
					if (isCssModule(source)) await checkCssModule(this, importer, source, extraOptions);
					return null;
				}
				const resolved = await this.resolve(source, importer, { ...extraOptions, skipSelf: true });
				if (!resolved || resolved.external) return resolved;
				const importerFile = fromRolldownModuleId(importer).replace(/[?#].*$/u, '');
				const fromPackage = importerFile.includes('/node_modules/') || !isPathInside(importerFile, appRoot);
				if (fromPackage) {
					const error = createUndeliverablePackageStylesheetError(appRoot, importerFile, source);
					const cssFile = fromRolldownModuleId(resolved.id).replace(/[?#].*$/u, '');
					checks.push({ importer, cssFile, fromPackage, error });
				}
				return toRolldownModuleId(`${fromRolldownModuleId(resolved.id)}${SIDE_EFFECT_QUERY}`);
			},
		},
		load: {
			filter: [include(idFilter(STYLESHEET_ID)), include(idFilter(SIDE_EFFECT_ID))],
			async handler(id) {
				if (id.endsWith(SIDE_EFFECT_QUERY)) {
					return { code: 'export default "";', moduleType: 'js', moduleSideEffects: true };
				}
				const file = fromRolldownModuleId(id);
				const { code, dependencies = [] } = await compiler.compileModule(file);
				for (const dependency of dependencies) {
					this.addWatchFile(dependency);
				}
				if (dependencies.length > 0) {
					watchFiles.set(file, new Set([...(watchFiles.get(file) ?? []), ...dependencies]));
				}
				return { code, moduleType: 'js' };
			},
		},
	};
}
