/**
 * Shared helpers for the Rolldown-backed build adapters.
 *
 * @remarks
 * The standard {@link RolldownBuildAdapter} uses these helpers for
 * BuildOptions → Rolldown mapping and dependency-graph extraction. Rolldown's
 * node platform keeps Node builtins external, so named output hashes cover
 * the bytes that are written.
 *
 * @module
 */

import { IMAGE_EXTENSIONS } from '../../plugins/app-assets.ts';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { path, type PathApi } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { stripVTControlCharacters } from 'node:util';
import { recordBuildEntryOutput, resolveBuildEntryPath, resolveRequestedBuildEntries } from '../build-graph.ts';
import { moduleVariantFile } from '../module-variant.ts';
import type {
	BundleError,
	ChunkingContext,
	InputOptions,
	OutputChunk,
	OutputOptions,
	PreRenderedChunk,
	RolldownLog,
	RolldownOutput,
	RolldownPlugin,
	PluginContext,
} from 'rolldown';
import { id as idFilter, include } from 'rolldown/filter';
import { escapeRegExp } from '../../utils/regex-escaping.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { findSourceKey, isPackageSourceKey } from '../../utils/source-key.ts';
import { isEcopagesEnvEnabled } from '../../environment.ts';
import { isBarePackageImportSpecifier } from '../../plugins/tsconfig-import-resolver.ts';
import { toInstalledModuleSpecifier, toPackageRootSpecifier } from '../../plugins/package-specifier.ts';
import { isServerOnlyModuleSpecifier } from '../../utils/file-roles.ts';
import { isNodeBuiltinSpecifier, nodeBuiltinSpecifiers } from '../../utils/node-builtin.ts';
import { createFileRoleGrammarPlugin } from './file-role-grammar-plugin.ts';
import { createInstalledModuleLocationPlugin, LOCATION_HASH } from './installed-module-location-plugin.ts';
import { createServerOnlyExportGuardPlugin } from './server-only-export-guard-plugin.ts';
import { createSsrScriptEntriesPlugin, ssrScriptEntryFile } from './ssr-script-entries-plugin.ts';
import { createWorkerEntriesPlugin } from './worker-entries-plugin.ts';
import { createAssetModulePlugins } from './asset-module-plugin.ts';
import { createStylesheetModulePlugin } from './stylesheet-module-plugin.ts';
import { realpathOfDirectory } from '../preserve-import-meta-transform.ts';
import { fileFromRolldownModuleId, fromRolldownModuleId, toRolldownModuleId } from './rolldown-module-id.ts';
import { createRolldownPluginBridge, type BuildModuleRecords, type ExposedImports } from './rolldown-plugin-bridge.ts';
import {
	isDeclaredAppPackageImport,
	isOwnPackageDependency,
	isWorkspacePackageImport,
} from './app-package-declarations.ts';
import type {
	BuildDependencyGraph,
	BuildFormat,
	BuildOptions,
	BuildOutput,
	BuildLog,
	BuildSuccess,
	BuildSourcemap,
} from '../build-adapter.ts';

import {
	ECOPAGES_PACKAGE_SCOPE,
	isEcopagesPackageExternal,
	publishedEcopagesPackageOf,
} from '../../utils/ecopages-packages.ts';
import { toPackagePath } from '../../utils/package-path.ts';
import { createDeniedFileGuardPlugin, DENIED_FILE_GUARD_RESOLVE_OPTIONS } from './denied-file-guard-plugin.ts';
import { createOneEcopagesPackagePlugin } from './one-ecopages-package-plugin.ts';
import {
	createServerGraphPlugins,
	FIXED_SERVER_GRAPH_ENTRY_FILES,
	serverGraphBoundSpecifiers,
	type ServerGraphPackageImport,
} from './server-graph-plugins.ts';
import { runtimeResolveConditions } from './resolve-conditions.ts';
import { RESOLVE_CALL } from '../standalone/plan-standalone-packages.ts';
import { exportsEcoPageAsDefault } from '../server/view-module.ts';
import { isScriptModule } from '../../plugins/eco-factory-calls.ts';
import type { PackageReach } from '../../plugins/package-reach.ts';
import { COMPILED_SOURCE_FILE, getBuildReach } from './build-reach.ts';

const coreSourceFile = path.fromFileUrl(import.meta.url);
const MAX_FLATTENED_PRESERVED_MODULE_NAME_BYTES = 120;
const PRESERVED_MODULE_NAME_HASH_LENGTH = 16;

let corePackageNames: Set<string> | undefined;

/**
 * Returns the set of packages declared as direct dependencies in core's own
 * `package.json` (all dependency fields combined).
 *
 * @remarks
 * Result is cached for the lifetime of the process. This is safe because
 * core's own package.json does not change at runtime.
 */
function getCorePackageNames(): Set<string> {
	if (corePackageNames) {
		return corePackageNames;
	}

	const packageJsonPath = path.fromFileUrl(new URL('../../../package.json', import.meta.url));
	corePackageNames = new Set<string>();

	try {
		const packageJson = JSON.parse(fileSystem.readFileSync(packageJsonPath)) as Record<string, unknown>;
		for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const) {
			const entries = packageJson[field];
			if (!entries || typeof entries !== 'object') {
				continue;
			}
			for (const name of Object.keys(entries as Record<string, unknown>)) {
				corePackageNames.add(name);
			}
		}
	} catch {
		// Return empty set on read/parse failure; packages will be bundled.
	}

	return corePackageNames;
}

function isPackageImport(id: string, contextRoot: string): boolean {
	return isBarePackageImportSpecifier(id, contextRoot);
}

function tryResolveModule(id: string, resolver: NodeJS.Require): string | undefined {
	try {
		return resolver.resolve(id);
	} catch {
		return undefined;
	}
}

function getAppRootRequire(cache: Map<string, NodeJS.Require>, contextRoot: string): NodeJS.Require {
	const cacheKey = path.resolve(contextRoot);
	let req = cache.get(cacheKey);
	if (!req) {
		req = createRequire(path.join(cacheKey, 'package.json'));
		cache.set(cacheKey, req);
	}
	return req;
}

/**
 * The extensions of the stylesheets and assets the build turns into modules.
 *
 * @remarks
 * An image counts without a Processor that loads it too: the build then says which Processor to add, where the runtime
 * would stop at an unknown file extension.
 */
function buildLoadedExtensions(options: BuildOptions): string[] {
	return [
		...(options.stylesheets?.extensions ?? ['.css']),
		...new Set([...(options.assets?.extensions ?? []), ...IMAGE_EXTENSIONS]),
	];
}

/**
 * Keeps an import of a package the app declares a bare specifier when the file the build resolves it to loads in the
 * runtime, and lets the build compile it otherwise.
 *
 * @remarks
 * Only packages the app declares and ships compiled stay external: the app's own `node_modules` resolves them at
 * runtime, so Integration renderers and server bundles share one instance (for example one React). The decision is
 * made from Rolldown's own resolution of the import (`this.resolve`, with its import kind and the build's
 * conditions), so the file judged is the file the graph would bundle, for a `require()` as for an `import`, and with
 * the conditions of the request or of the runtime alike. The import is bundled when that file is one the build
 * compiles, or an id with a query, a variant of its file a plugin names: TypeScript or JSX
 * ({@link COMPILED_SOURCE_FILE}), a stylesheet, which becomes its module (a CSS Module's class map), or a view of an extension a server graph's Integration owns: an `.html` or `.mdx` file, which the View
 * Reference plugin then rejects with the fixes, or a native script module (`.js`, `.mjs`, `.cjs`) whose default export
 * is a literal `eco.page(...)` call, which becomes a View Reference. A native script module that declares no view
 * stays external although an Integration owns its extension, so with `.js` registered the app's `react` is still the
 * one React its renderer loads. Any other file, `.js`, `.json`, `.node`, `.wasm` or one without an extension, loads in
 * the runtime, unless it is a module that reaches something only a build loads ({@link getBuildReach}), or JSON that
 * a bundled module of an installed package imports. An import that does not resolve stays external as well. Workspace packages are bundled too,
 * except the Ecopages packages ({@link isEcopagesPackageExternal}). Undeclared compiled packages are handled by
 * {@link createInstalledPackageExternalPlugin}, because isolated installs (pnpm, Bun's isolated linker) do not
 * expose them as bare specifiers to output directories like `.eco/` or `dist/server/`.
 *
 * The output resolves a bare specifier as the app does. A module that the graph bundles from another package, installed or
 * linked ({@link isOwnPackageDependency}), may have another version of the package installed beside it, and then names
 * that file by its path ({@link namesInstalledFile}), so it gets what its package itself loads. A linked package
 * develops with its own peers, for which pnpm installs another copy of the same version of a dependency: the app's is
 * used then, so both share one React.
 */
function createDeclaredPackageExternalPlugin(
	options: BuildOptions,
	contextRoot: string,
	needsBuild: PackageReach,
): RolldownPlugin {
	const viewExtensions = (options.serverGraph?.integrations ?? []).flatMap((integration) => integration.extensions);
	const loadedExtensions = buildLoadedExtensions(options);
	const declaresView = (file: string) =>
		!isScriptModule(file) || exportsEcoPageAsDefault(fileSystem.readFileSync(file), file);
	const isCompiled = (file: string) =>
		COMPILED_SOURCE_FILE.test(file) ||
		loadedExtensions.some((extension) => file.toLowerCase().endsWith(extension)) ||
		(viewExtensions.some((extension) => file.endsWith(extension)) && declaresView(file));
	const isBundled = (file: string, importingFile: string | undefined) =>
		file.includes('?') ||
		isCompiled(file.replace(/#.*$/u, '')) ||
		(isInstalledCompiledModule(file) && needsBuild.reaches(file)) ||
		(file.endsWith('.json') && importingFile !== undefined && isInstalledCompiledModule(importingFile));
	const isOwnVersion = (importingFile: string, id: string, idOfApp: string | undefined) => {
		if (id === idOfApp) return false;
		if (idOfApp === undefined || isInstalledCompiledModule(importingFile)) return true;
		return toPackagePath(fromRolldownModuleId(id)) !== toPackagePath(fromRolldownModuleId(idOfApp));
	};
	const mayHaveOwnVersion = (id: string, importingFile: string) =>
		isInstalledCompiledModule(importingFile) || isOwnPackageDependency(id, importingFile, contextRoot);
	const bindsGraph = options.serverGraph !== undefined && options.serverGraph.scanEntryGraph === undefined;
	const namesDeclaredPackage = (id: string) =>
		isPackageImport(id, contextRoot) &&
		!isWorkspacePackageImport(id, contextRoot) &&
		isDeclaredAppPackageImport(id, contextRoot) &&
		!(bindsGraph && serverGraphBoundSpecifiers(options.serverGraph?.appRoot ?? contextRoot).has(id));
	const appImporter = toRolldownModuleId(path.join(contextRoot, 'package.json'));
	return {
		name: 'ecopages-declared-package-external',
		resolveId: {
			filter: { id: /^[^./\\\0]/u },
			async handler(id, importer, extraOptions) {
				if (!namesDeclaredPackage(id)) return null;
				const resolved = await this.resolve(id, importer, { ...extraOptions, skipSelf: true });
				if (resolved === null) return { id, external: true };
				if (resolved.external || resolved.id.startsWith('\0')) return resolved;
				const importingFile = importerFile(importer)?.replace(/\?.*$/u, '');
				if (isBundled(fromRolldownModuleId(resolved.id), importingFile)) return resolved;
				if (importingFile !== undefined && mayHaveOwnVersion(id, importingFile)) {
					const ofApp = await this.resolve(id, appImporter, { ...extraOptions, skipSelf: true });
					if (isOwnVersion(importingFile, resolved.id, ofApp?.id)) {
						return this.resolve(resolved.id, importer, extraOptions);
					}
				}
				return { id, external: true };
			},
		},
	};
}

/**
 * Whether the package `name`, installed in a `node_modules` folder above `contextRoot`, is not private.
 *
 * @remarks
 * For an import `require.resolve` cannot answer, such as an export with only an `import` condition: the runtime
 * resolves it with ESM conditions, and a published Ecopages package exports only modules it loads natively.
 */
function isPublishedInstalledPackage(name: string, contextRoot: string): boolean {
	for (let dir = contextRoot; ; dir = path.dirname(dir)) {
		const manifest = path.join(dir, 'node_modules', name, 'package.json');
		if (fileSystem.exists(manifest)) {
			return (JSON.parse(fileSystem.readFileSync(manifest).toString()) as { private?: unknown }).private !== true;
		}
		if (path.dirname(dir) === dir) return false;
	}
}

/**
 * Answers which imports stay external before any plugin resolves them.
 *
 * @remarks
 * `externalPackages` never makes an import with a query external: it names a variant only a plugin of the build can make,
 * and no runtime resolves it.
 */
function createExternalMatcher(
	options: BuildOptions,
	appRootRequireCache: Map<string, NodeJS.Require>,
): (id: string) => boolean {
	const explicitExternals = new Set(options.external ?? []);
	const externalPackages = options.externalPackages === true;
	const contextRoot = options.root ? path.resolve(options.root) : path.cwd();
	const ecopagesExternals = new Map<string, boolean>();
	const isDeclaredEcopagesExternal = (id: string): boolean => {
		let answer = ecopagesExternals.get(id);
		if (answer === undefined) {
			if (!id.startsWith(ECOPAGES_PACKAGE_SCOPE) || !isDeclaredAppPackageImport(id, contextRoot)) {
				answer = false;
			} else {
				const resolved = tryResolveModule(id, getAppRootRequire(appRootRequireCache, contextRoot));
				answer = resolved
					? isEcopagesPackageExternal(id, resolved)
					: isPublishedInstalledPackage(toPackageRootSpecifier(id), contextRoot);
			}
			ecopagesExternals.set(id, answer);
		}
		return answer;
	};
	const bindsGraph = options.serverGraph !== undefined && options.serverGraph.scanEntryGraph === undefined;
	return (id: string): boolean => {
		if (explicitExternals.has(id)) {
			return true;
		}
		if (!externalPackages || id.includes('?') || !isPackageImport(id, contextRoot)) {
			return false;
		}
		if (bindsGraph && serverGraphBoundSpecifiers(options.serverGraph?.appRoot ?? contextRoot).has(id)) return false;
		return isDeclaredEcopagesExternal(id);
	};
}

const DEPLOY_LAYOUT_DOCS_URL = 'https://ecopages.app/docs/reference/deployment';
const MAX_WARNED_PACKAGE_NAMES = 5;

/**
 * The warning for a deployed server output file whose imports resolve outside the app folder, or `undefined` when
 * none does.
 *
 * @remarks
 * Such a package (in a workspace root `node_modules`, a global package store,
 * behind a symlinked root) is not copied with the app folder, so a moved
 * server build cannot load it. Only builds with
 * {@link BuildOptions.reportPackagesOutsideRoot} report it: the server graph
 * that `ecopages build` writes, in one line for the whole graph. The line names the first
 * {@link MAX_WARNED_PACKAGE_NAMES} packages and counts the rest.
 */
function describePackagesOutsideAppRoot(outputLabel: string, packageNames: Iterable<string>): string | undefined {
	const sorted = [...packageNames].sort();
	if (sorted.length === 0) return undefined;
	const hidden = sorted.length - MAX_WARNED_PACKAGE_NAMES;
	const names = sorted.slice(0, MAX_WARNED_PACKAGE_NAMES).join(', ');
	const count = sorted.length === 1 ? '1 package' : `${sorted.length} packages`;
	return `${outputLabel} imports ${count} from outside the app folder (${hidden > 0 ? `${names} and ${hidden} more` : names}); copy them with the app or build from a standalone install: ${DEPLOY_LAYOUT_DOCS_URL}`;
}

function isUndeclaredPackageImport(id: string, contextRoot: string): boolean {
	return (
		!isNodeBuiltinSpecifier(id) && isPackageImport(id, contextRoot) && !isDeclaredAppPackageImport(id, contextRoot)
	);
}

/**
 * @remarks
 * A store whose real path has no `node_modules` segment is not recognised, so
 * its packages are bundled. Yarn Plug'n'Play archives (`.zip` paths) are
 * bundled too: Node cannot import a path into an archive without the PnP
 * loader, so PnP installs are not supported for relocated server output.
 */
function isInstalledCompiledModule(filePath: string): boolean {
	return /\.[cm]?js$/u.test(filePath) && filePath.includes('/node_modules/') && !filePath.includes('.zip/');
}

/**
 * Whether `id` names a file by its path from a module the graph bundles: an absolute path, or a relative one in a module
 * under `node_modules`.
 */
function namesInstalledFile(id: string, importer: string): boolean {
	if (id.includes('?')) return false;
	if (path.isAbsolute(id)) return true;
	return id.startsWith('.') && fromRolldownModuleId(importer).split('?')[0]!.includes('/node_modules/');
}

/**
 * Returns the import specifier that a server output file in `outdir` uses to load an installed package file.
 *
 * @remarks
 * The specifier is a `./` or `../` path relative to `outdir`. On Windows a package installed on another drive
 * than `outdir` (a temp folder on `C:` and a checkout on `D:`) has no relative path, so it is a `file:` URL,
 * which Node's ESM loader accepts where a bare `D:/` path is rejected. `pathApi` exists so tests can run the
 * Windows rules on any platform.
 */
export function toInstalledPackageExternalId(resolvedPath: string, outdir: string, pathApi: PathApi = path): string {
	const relativePath = pathApi.relative(outdir, resolvedPath);
	if (pathApi.isAbsolute(relativePath)) {
		return pathApi.toFileUrl(resolvedPath).href;
	}
	return relativePath.startsWith('../') ? relativePath : `./${relativePath}`;
}

/** The files of installed packages the output names by path, which must be there when it runs. */
type InstalledFiles = {
	/** The packages of those files that lie outside the app folder. */
	outsideRoot: ReadonlySet<string>;
	/** Records that `importer` needs `file`, which it asked for as `specifier`, and returns its path from the output. */
	refer(specifier: string, importer: string | undefined, file: string): string;
	/**
	 * Records that the output reads the location of `file`, by its path and a {@link LOCATION_HASH}, and returns the
	 * path from the output.
	 *
	 * @remarks
	 * A standalone build renames these paths by their text, and an import of the same file to the name of its package,
	 * which is no location. The hash tells the two apart.
	 */
	locate(file: string): string;
};

function createInstalledFiles(
	contextRoot: string,
	outdir: string,
	onPackageImport?: (packageImport: ServerGraphPackageImport) => void,
): InstalledFiles {
	const outsideRoot = new Set<string>();
	let realOutdir: string | undefined;
	let realContextRoot: string | undefined;
	const record = (specifier: string, importer: string | undefined, file: string, hash = ''): string => {
		realOutdir ??= realpathOfDirectory(outdir);
		realContextRoot ??= realpathOfDirectory(contextRoot);
		if (!isPathInside(file, realContextRoot)) {
			outsideRoot.add(
				path.isAbsolute(specifier) ? installedNameOf(specifier) : toPackageRootSpecifier(specifier),
			);
		}
		const id = toInstalledPackageExternalId(file, realOutdir);
		onPackageImport?.({ specifier, importer: importerFile(importer), emittedAs: `${id}${hash}` });
		return id;
	};
	return {
		outsideRoot,
		refer: (specifier, importer, file) => record(specifier, importer, file),
		locate: (file) => record(file, undefined, file, LOCATION_HASH),
	};
}

/**
 * Keeps installed compiled packages external as paths relative to the output
 * directory.
 *
 * @remarks
 * A compiled package can depend on its location on disk: it loads a native
 * binding (`sharp`, `oxc-parser`), a platform package, or a sibling file
 * through `createRequire(import.meta.url)` or `__dirname`. Bundled into
 * `dist/server/`, that lookup starts from the wrong folder and fails at
 * runtime, and the bundle cannot tell which packages do it. So server builds
 * bundle source code only (the app, workspace packages, TypeScript or JSX
 * packages) and keep every other compiled module installed in `node_modules`
 * external, including the dependencies of bundled workspace packages. The
 * Ecopages packages stay external even when linked from source
 * ({@link isEcopagesPackageExternal}).
 *
 * Under isolated installs (pnpm, Bun's isolated linker) a package the app does
 * not declare is not reachable as a bare specifier from `dist/server`, so the
 * hook resolves it through Rolldown, from the importer (or, for Core's own
 * dependencies, from Core), so the `node` and `import` conditions apply and
 * the result is a real path, and returns a `./` or `../` path that Rolldown
 * writes unchanged. The output keeps working when `dist` and `node_modules`
 * move together, for example into a container image.
 *
 * The path is computed here rather than with `external: 'relative'`, because
 * Rolldown 1.2 computes that path from `cwd` instead of the output directory.
 * It is relative to `outdir`, so `generateBundle` rejects a chunk written in a
 * subdirectory that imports one of these paths. With `report` (`dir`, the
 * directory the output runs from) it also reports the packages that resolve
 * outside the app folder, naming the entry files by their path in that
 * directory.
 *
 * A compiled module that reaches something no runtime loads, such as a
 * stylesheet ({@link getBuildReach}), is bundled instead.
 *
 * A module of the graph may name an installed file itself, by its absolute path
 * or, in a package module the graph bundles, relative to it
 * ({@link namesInstalledFile}). That file stays external as well: the package
 * loads it from there, and a bundled one would be a second instance.
 *
 * Packages the app declares stay bare specifiers through the `external`
 * option, which Rolldown checks before this hook. Workspace and source packages
 * other than the Ecopages packages, and anything that does not resolve, are
 * bundled. On Windows a package on another drive than
 * `outdir` stays external as a `file:` URL.
 */
function createInstalledPackageExternalPlugin(
	contextRoot: string,
	installedFiles: InstalledFiles,
	needsBuild: PackageReach,
	report?: { dir: string; onReport: NonNullable<BuildOptions['reportPackagesOutsideRoot']> },
): RolldownPlugin {
	const reportDir = report?.dir;
	const coreNames = getCorePackageNames();
	const externalIds = new Set<string>();
	const staysInstalled = (file: string) => isInstalledCompiledModule(file) && !needsBuild.reaches(file);
	const staysExternal = (id: string, resolvedPath: string) =>
		staysInstalled(resolvedPath) || isEcopagesPackageExternal(id, resolvedPath);
	const toExternal = (specifier: string, importer: string | undefined, resolvedPath: string) => {
		const externalId = installedFiles.refer(specifier, importer, resolvedPath);
		if (!externalId.startsWith('file:')) externalIds.add(externalId);
		return { id: externalId, external: true };
	};
	return {
		name: 'ecopages-installed-package-external',
		resolveId: {
			filter: { id: /^[^\\\0]/u },
			async handler(id, importer, extraOptions) {
				if (importer && namesInstalledFile(id, importer)) {
					const resolved = await this.resolve(id, importer, { ...extraOptions, skipSelf: true });
					const file = resolved && !resolved.external ? fromRolldownModuleId(resolved.id) : undefined;
					return file && staysInstalled(file) ? toExternal(file, importer, file) : null;
				}
				if (!isUndeclaredPackageImport(id, contextRoot)) {
					return null;
				}
				const packageName = toPackageRootSpecifier(id);
				const resolveOptions = { ...extraOptions, skipSelf: true };
				let resolvedFrom = importer;
				let resolved = importer ? await this.resolve(id, importer, resolveOptions) : null;
				if (!resolved && coreNames.has(packageName)) {
					resolvedFrom = coreSourceFile;
					resolved = await this.resolve(id, coreSourceFile, resolveOptions);
				}
				const resolvedPath = resolved && !resolved.external ? fromRolldownModuleId(resolved.id) : undefined;
				if (!resolvedPath || !staysExternal(id, resolvedPath)) {
					return null;
				}
				return toExternal(id, resolvedFrom, resolvedPath);
			},
		},
		generateBundle(_outputOptions, bundle) {
			const entryFileNames: string[] = [];
			for (const output of Object.values(bundle)) {
				if (output.type === 'chunk' && output.isEntry) entryFileNames.push(output.fileName);
				if (output.type !== 'chunk' || !output.fileName.includes('/')) continue;
				const nested = [...output.imports, ...output.dynamicImports].find((id) => externalIds.has(id));
				if (nested) {
					this.error(
						`[installed-package-external] "${output.fileName}" is written below the output directory but imports "${nested}", a path relative to the output directory. Use flat entry and chunk file names for builds with externalPackages.`,
					);
				}
			}
			if (reportDir) {
				const outputLabel =
					entryFileNames.length === 1
						? path.relative(contextRoot, path.join(reportDir, entryFileNames[0]!))
						: `The server graph in ${path.relative(contextRoot, reportDir) || '.'}/`;
				const warning = describePackagesOutsideAppRoot(outputLabel, installedFiles.outsideRoot);
				if (warning) report?.onReport({ output: outputLabel, warning });
			}
		},
	};
}

/** The name of the `node_modules` folder an installed file is in. */
function installedNameOf(file: string): string {
	return toPackageRootSpecifier(toInstalledModuleSpecifier(file) ?? file);
}

/** The file a module id names, or `undefined` for a virtual module or no importer. */
function importerFile(id: string | undefined): string | undefined {
	return id === undefined || id.startsWith('\0') ? undefined : fromRolldownModuleId(id);
}

/**
 * Reports each import of a package by its bare name that the output leaves to the runtime, with the module it is in,
 * and each package a literal `import.meta.resolve()` or `require.resolve()` names ({@link RESOLVE_CALL}).
 *
 * @remarks
 * Every plugin that keeps a package external, the server graph's binding of core included, leaves the bare name in
 * the importing module's resolved ids, so this one hook sees them all. A path or `file:` URL to an installed file is
 * reported by {@link createInstalledPackageExternalPlugin}, which knows the name it stands for. A resolve call is no
 * import, so the output keeps its specifier as written: it is reported when it resolves to a package the output
 * leaves to the runtime, as an import of it would.
 */
function createPackageImportReportPlugin(
	onPackageImport: (packageImport: ServerGraphPackageImport) => void,
): RolldownPlugin {
	return {
		name: 'ecopages-package-import-report',
		async transform(code, id) {
			const importer = importerFile(id);
			for (const [, , specifier] of code.matchAll(RESOLVE_CALL)) {
				if (!isPackageSpecifier(specifier!)) continue;
				const resolved = await this.resolve(specifier!, id, { skipSelf: true });
				if (resolved?.external) onPackageImport({ specifier: specifier!, importer, emittedAs: specifier! });
			}
			return null;
		},
		moduleParsed(info) {
			const importer = importerFile(info.id);
			for (const id of [...info.importedIds, ...info.dynamicallyImportedIds]) {
				if (isPackageSpecifier(id)) {
					onPackageImport({ specifier: id, importer, emittedAs: id });
				}
			}
		},
	};
}

/** Whether `specifier` names a package by its bare name, not a path, a URL or a built-in. */
function isPackageSpecifier(specifier: string): boolean {
	return /^[^./\\\0]/u.test(specifier) && !specifier.includes(':') && !isNodeBuiltinSpecifier(specifier);
}

/**
 * Names the import chain from the nearest app module to `specifier`, as ` (imported from <app module> > <package module> > ...)`.
 *
 * @remarks
 * A package's own modules are not what the author wrote: when a bare `import 'pg'` reaches a built-in, the useful
 * answer is the app module that imported the package. The walk follows each module's first importer until it
 * leaves `node_modules` or reaches an entry, so the chain is the first path the bundler found. Rolldown ids are
 * native paths, so each is converted to forward slashes before the `node_modules` test and kept native for
 * `getModuleInfo`.
 */
function describeImportChain(
	context: Pick<PluginContext, 'getModuleInfo'>,
	importer: string,
	specifier: string,
): string {
	const chain: string[] = [];
	const seen = new Set<string>();
	for (let current: string | undefined = importer; current && !seen.has(current);) {
		seen.add(current);
		const id = fromRolldownModuleId(current);
		chain.unshift(id);
		if (!id.split('/').includes('node_modules')) break;
		current = context.getModuleInfo(current)?.importers[0];
	}
	return ` (imported from ${[...chain, specifier].join(' > ')})`;
}

const nodeBuiltinFilter = new RegExp(
	`^(?:node:.*|${[...nodeBuiltinSpecifiers].map((specifier) => escapeRegExp(specifier)).join('|')})$`,
);

/**
 * Rejects Node builtins and `.server` modules in browser-target builds.
 *
 * @remarks
 * With `platform: 'browser'`, Rolldown leaves `node:*` imports in the output as
 * bare specifiers. This plugin fails the build instead so server-only graphs
 * cannot reach the browser as silent CORS errors.
 *
 * A built-in is recorded where it resolves and reported at `buildEnd`, because the importer chain through
 * `node_modules` to the app module is only known once every module is parsed.
 *
 * The `.server` check reads the resolved ids a module imports once it is parsed,
 * not the specifiers as written, so an alias such as a `package.json` `imports`
 * entry or a tsconfig path is rejected like a relative import. Rolldown has no
 * importer at `load`, so `moduleParsed` is the earliest hook that can name it.
 */
export function createBrowserServerOnlyGuardPlugin(): RolldownPlugin {
	const rejectServerOnly = (id: string, importer: string | undefined): never => {
		const from = importer ? ` (imported from ${fromRolldownModuleId(importer)})` : '';
		throw new Error(
			`[browser-build] server-only module "${fromRolldownModuleId(id)}" cannot be bundled for the browser${from}. Check the browser graph boundary for the importer.`,
		);
	};
	const builtinImports: { id: string; importer: string | undefined }[] = [];
	return {
		name: 'ecopages-browser-server-only-guard',
		resolveId: {
			filter: [include(idFilter(nodeBuiltinFilter))],
			handler(id, importer) {
				if (!isNodeBuiltinSpecifier(id)) {
					return null;
				}
				builtinImports.push({ id, importer });
				return { id, external: true };
			},
		},
		buildStart() {
			builtinImports.length = 0;
		},
		buildEnd() {
			const first = builtinImports[0];
			if (!first) return;
			const chain = first.importer ? describeImportChain(this, first.importer, first.id) : '';
			throw new Error(
				`[browser-build] Node builtin "${first.id}" cannot be bundled for the browser${chain}. Keep server-only code in a ".server" module that only server-side hooks such as props import, or check package "browser" exports and the client-graph boundary.`,
			);
		},
		moduleParsed(info) {
			if (info.isEntry && isServerOnlyModuleSpecifier(info.id)) {
				rejectServerOnly(info.id, undefined);
			}
			for (const imported of [...info.importedIds, ...info.dynamicallyImportedIds]) {
				if (isServerOnlyModuleSpecifier(imported)) {
					rejectServerOnly(imported, info.id);
				}
			}
		},
	};
}

function mapRolldownFormat(value: BuildFormat | undefined): 'esm' | 'cjs' | 'iife' | undefined {
	switch (value) {
		case 'cjs':
			return 'cjs';
		case 'iife':
			return 'iife';
		default:
			return 'esm';
	}
}

function mapRolldownSourcemap(value: BuildSourcemap | undefined): boolean | 'inline' | 'hidden' {
	switch (value) {
		case 'none':
			return false;
		case 'inline':
			return 'inline';
		case 'external':
		case 'hidden':
			return 'hidden';
		case 'linked':
			return true;
		default:
			return true;
	}
}

function mapRolldownJsx(jsx: NonNullable<BuildOptions['jsx']>): Record<string, unknown> {
	const { factory, fragment, ...rest } = jsx;
	const out: Record<string, unknown> = { ...rest };
	if (factory !== undefined) {
		out.pragma = factory;
	}
	if (fragment !== undefined) {
		out.pragmaFrag = fragment;
	}
	return out;
}

function toEntryFileNamesPattern(value: string | undefined): { pattern: string; literal: boolean } | undefined {
	if (!value) {
		return undefined;
	}
	const literal = !/\[[^\]]+\]/u.test(value);
	const stripped = value.replaceAll(/\.?\[ext\]/g, '');
	if (stripped.length === 0) {
		return undefined;
	}
	return { pattern: stripped, literal };
}

function getJavaScriptOutExtension(options: BuildOptions, literal: boolean): string | undefined {
	if (literal) {
		return undefined;
	}
	if (options.environment === 'browser') {
		return '.js';
	}
	if (options.format === 'cjs') {
		return '.cjs';
	}
	return '.mjs';
}

function normalizeOutputPath(outputPath: string, outdir: string): string {
	return path.isAbsolute(outputPath) ? path.normalize(outputPath) : path.normalize(path.join(outdir, outputPath));
}

const BUILD_LOG_KEYS = ['code', 'hook', 'id', 'loc', 'plugin'] as const satisfies ReadonlyArray<keyof BuildLog>;

/**
 * Copies the {@link BuildLog} fields of a Rolldown error or warning into a plain log.
 *
 * @remarks
 * Other own fields, such as a PostCSS error's `source` or `postcssNode` or Rolldown's `binding` and `ids`, are left out. `message` and
 * `stack` are read explicitly because they are not enumerable on `Error` instances. Terminal colour codes
 * are stripped from `message` and `frame` so the log can be shown outside a terminal.
 */
export function toBuildLog(entry: unknown): BuildLog {
	if (!entry || typeof entry !== 'object' || typeof (entry as RolldownLog).message !== 'string') {
		return { message: 'Unknown build error' };
	}
	const source = entry as RolldownLog;
	const log: BuildLog = { message: stripVTControlCharacters(source.message) };
	for (const key of BUILD_LOG_KEYS) {
		if (source[key] !== undefined) {
			Object.assign(log, { [key]: source[key] });
		}
	}
	if (typeof log.id === 'string') {
		log.id = fromRolldownModuleId(log.id);
	}
	if (typeof log.loc?.file === 'string') {
		log.loc = { ...log.loc, file: fromRolldownModuleId(log.loc.file) };
	}
	if (typeof source.frame === 'string') {
		log.frame = stripVTControlCharacters(source.frame);
	}
	if (typeof source.stack === 'string') {
		log.stack = source.stack;
	}
	return log;
}

/**
 * The error a plugin threw while another plugin resolved an import through `this.resolve`, or `error` itself.
 *
 * @remarks
 * Rolldown gives the outer plugin an error that names only the specifier, with the real one as its `cause`. The outer
 * plugins are core's own, so without this the reason would never show.
 */
function unwrapNestedResolve(error: unknown): unknown {
	let reason = error;
	while (reason instanceof Error && reason.cause instanceof Error && / in `this\.resolve`\.$/u.test(reason.message)) {
		reason = reason.cause;
	}
	return reason;
}

/**
 * Converts a build failure into logs, one per underlying error of a Rolldown `BundleError`.
 *
 * @remarks
 * Only a `BundleError` is expanded. An `AggregateError` an `EcoBuildPlugin` setup threw is one failure
 * and becomes one log.
 */
export function toBuildLogs(error: unknown): BuildLog[] {
	const errors =
		error instanceof Error && !(error instanceof AggregateError) ? (error as BundleError).errors : undefined;
	return (Array.isArray(errors) && errors.length > 0 ? errors : [error]).map((entry) =>
		toBuildLog(unwrapNestedResolve(entry)),
	);
}

/** Translated Rolldown options for one {@link BuildOptions} request. */
export interface ResolvedRolldownOptions {
	inputOptions: InputOptions;
	outputOptions: OutputOptions;
}

function buildRolldownTransformOptions(options: BuildOptions): Record<string, unknown> | undefined {
	const transformOptions: Record<string, unknown> = {};
	if (options.define) {
		transformOptions.define = options.define;
	}
	if (options.jsx) {
		transformOptions.jsx = mapRolldownJsx(options.jsx);
	}
	if (options.target && /^(?:es|chrome|edge|firefox|safari|hermes|deno|ios)/.test(options.target)) {
		transformOptions.target = options.target;
	}
	return Object.keys(transformOptions).length > 0 ? transformOptions : undefined;
}

/** The plugins that keep package imports external and report them, as `externalPackages` and `serverGraph` ask. */
function createPackageImportPlugins(
	options: BuildOptions,
	contextRoot: string,
	outdir: string,
	installedFiles: InstalledFiles,
): RolldownPlugin[] {
	const onPackageImport = options.serverGraph?.onPackageImport;
	const needsBuild = getBuildReach(options.conditions ?? runtimeResolveConditions(), buildLoadedExtensions(options));
	const external =
		options.externalPackages === true
			? [
					createDeclaredPackageExternalPlugin(options, contextRoot, needsBuild),
					createInstalledPackageExternalPlugin(
						contextRoot,
						installedFiles,
						needsBuild,
						options.reportPackagesOutsideRoot
							? { dir: options.runtimeOutdir ?? outdir, onReport: options.reportPackagesOutsideRoot }
							: undefined,
					),
				]
			: [];
	return onPackageImport ? [...external, createPackageImportReportPlugin(onPackageImport)] : external;
}

/** The records the plugin bridge fills: the exposed imports only for a build that asks for them. */
function selectBridgeRecords({ exposedImports }: BuildOptions, records: BuildModuleRecords) {
	return { ...records, exposed: exposedImports ? records.exposed : undefined };
}

/** The plugins of the server graph, and the one that tells each installed module it compiles where its file is. */
function createServerModulePlugins(options: BuildOptions, installedFiles: InstalledFiles): RolldownPlugin[] {
	const { serverGraph } = options;
	const plugins = serverGraph ? createServerGraphPlugins(serverGraph) : [];
	if (options.externalPackages === true && options.preserveModules && !serverGraph?.scanEntryGraph) {
		plugins.push(createInstalledModuleLocationPlugin(installedFiles.locate));
	}
	return plugins;
}

async function buildRolldownInputPlugins(
	options: BuildOptions,
	contextRoot: string,
	outdir: string,
	rolldownPlatform: 'browser' | 'node',
	records: BuildModuleRecords,
): Promise<RolldownPlugin[]> {
	const entrypoints = Array.isArray(options.entrypoints)
		? Object.fromEntries(options.entrypoints.map((entry, index) => [String(index), entry]))
		: { ...options.entrypoints };
	const appPlugins = await createRolldownPluginBridge(
		(options.plugins ?? []).filter((plugin) => plugin.environments?.includes(options.environment) ?? true),
		contextRoot,
		{ entrypoints, ...selectBridgeRecords(options, records) },
	);
	const assetModules = createAssetModulePlugins(contextRoot, options.assets, records.watchFiles);
	const installedFiles = createInstalledFiles(contextRoot, outdir, options.serverGraph?.onPackageImport);
	return [
		...(options.environment === 'browser' ? [createDeniedFileGuardPlugin(contextRoot, records.pluginModules)] : []),
		...createPackageImportPlugins(options, contextRoot, outdir, installedFiles),
		createFileRoleGrammarPlugin(),
		...(rolldownPlatform === 'browser' ? [createBrowserServerOnlyGuardPlugin()] : []),
		...(options.environment === 'browser' && options.packageChunks ? [createOneEcopagesPackagePlugin()] : []),
		createStylesheetModulePlugin(
			{
				root: contextRoot,
				deliveredStylesheets: options.deliveredStylesheets,
				deliveredStylesheetsByEntry: options.deliveredStylesheetsByEntry,
				serverEntry: options.serverGraph?.entryPath,
				exposedModules: records.exposed.modules,
			},
			options.stylesheets,
			records.watchFiles,
		),
		assetModules.beforeApp,
		...appPlugins,
		assetModules.afterApp,
		...(options.environment === 'browser' && options.serverOnlyExportGuard !== false
			? [createServerOnlyExportGuardPlugin()]
			: []),
		...(options.environment === 'browser' && options.workerEntries !== false ? [createWorkerEntriesPlugin()] : []),
		...(options.ssrScriptEntries === true
			? [
					createSsrScriptEntriesPlugin(contextRoot, options.serverGraph?.onSsrScriptEntry, (script) =>
						Boolean(options.serverGraph?.reuseModules?.has(script)),
					),
				]
			: []),
		...createServerModulePlugins(options, installedFiles),
	];
}

/**
 * @remarks
 * `preserveEntrySignatures` is `'allow-extension'` already, but Rolldown warns that it sets the value implicitly
 * when a group sets `includeDependenciesRecursively: false`, so the build names it for package chunks.
 */
async function buildRolldownInputOptions(
	options: BuildOptions,
	contextRoot: string,
	outdir: string,
	external: (id: string) => boolean,
	rolldownPlatform: 'browser' | 'node',
	records: BuildModuleRecords,
): Promise<InputOptions> {
	const conditionNames = options.conditions ?? (rolldownPlatform === 'node' ? runtimeResolveConditions() : undefined);
	return {
		input: options.entrypoints,
		cwd: contextRoot,
		external,
		platform: rolldownPlatform,
		transform: buildRolldownTransformOptions(options),
		resolve: {
			...(conditionNames ? { conditionNames } : {}),
			...(options.environment === 'browser' ? DENIED_FILE_GUARD_RESOLVE_OPTIONS : {}),
		},
		treeshake: typeof options.treeshaking === 'boolean' ? options.treeshaking : true,
		...(options.packageChunks ? { preserveEntrySignatures: 'allow-extension' as const } : {}),
		checks: {
			moduleLevelDirective: false,
			...(isEcopagesEnvEnabled('ECOPAGES_PROFILE_BUILD') ? {} : { pluginTimings: false }),
		},
		experimental: {
			importAttributes: options.importAttributes,
			...(getServerOutputRoot(options) ? { attachDebugInfo: 'none' as const } : {}),
		},
		plugins: await buildRolldownInputPlugins(options, contextRoot, outdir, rolldownPlatform, records),
	};
}

function resolveRolldownEntryFileNames(options: BuildOptions): string {
	const entryFileNames = toEntryFileNamesPattern(options.naming);
	const jsExtension = getJavaScriptOutExtension(options, entryFileNames?.literal ?? false);
	if (entryFileNames) {
		return jsExtension ? `${entryFileNames.pattern}${jsExtension}` : entryFileNames.pattern;
	}
	return jsExtension ? `[name]${jsExtension}` : '[name]';
}

function shouldDisableRolldownCodeSplitting(options: BuildOptions): boolean {
	if (options.splitting !== false) {
		return false;
	}
	const entrypointCount = Array.isArray(options.entrypoints)
		? options.entrypoints.length
		: Object.keys(options.entrypoints).length;
	return entrypointCount === 1;
}

function truncateUtf8(value: string, maximumBytes: number): string {
	let prefix = '';
	let prefixBytes = 0;
	for (const character of value) {
		const characterBytes = Buffer.byteLength(character);
		if (prefixBytes + characterBytes > maximumBytes) break;
		prefix += character;
		prefixBytes += characterBytes;
	}
	return prefix;
}

function flattenPreservedModuleName(sourceName: string): string {
	const flattened = path
		.fromNative(sourceName)
		.split('/')
		.filter((segment) => segment !== '' && segment !== '.' && segment !== '..')
		.join('-')
		.replaceAll(':', '');
	if (Buffer.byteLength(flattened) <= MAX_FLATTENED_PRESERVED_MODULE_NAME_BYTES) return flattened;
	const digest = createHash('sha256').update(sourceName).digest('hex').slice(0, PRESERVED_MODULE_NAME_HASH_LENGTH);
	const prefixBytes = MAX_FLATTENED_PRESERVED_MODULE_NAME_BYTES - digest.length - 1;
	return `${truncateUtf8(flattened, prefixBytes)}-${digest}`;
}

/**
 * The app root a server build names its modules against, which sets how it names modules outside that root, or
 * `undefined` for any other build.
 *
 * @remarks
 * A server build that preserves modules under a root is a server graph build, in development and production alike.
 * Its output names a module outside the root by the module's package (`toSourceKey`) in its file name and its
 * sourcemap, and carries no `// <module id>` comments, which Rolldown writes relative to the build folder: from
 * outside the folder that holds the package, that path climbs to the package's absolute path.
 *
 * The test is the build's shape, a server build that preserves modules, and not whether a server graph exists: a
 * Pages graph build of an app without a server entry has no server graph, yet it emits server modules that
 * `server-modules.json` records and `ecopages start` imports, so their names and sourcemaps must survive a move as
 * well.
 */
function getServerOutputRoot(options: BuildOptions): string | undefined {
	return options.environment === 'server' && options.preserveModules ? options.preserveModulesRoot : undefined;
}

/** The package source key of `file` without its extension, or `undefined` for a file inside `root`. */
function findPackageModuleName(root: string, file: string): string | undefined {
	const key = findSourceKey(root, file);
	return key !== undefined && isPackageSourceKey(key) ? key.replace(/\.[^./]+$/u, '') : undefined;
}

/**
 * Names preserved modules after their source paths while keeping each flat filename below the filesystem component limit.
 *
 * @remarks
 * `preserveModules` otherwise mirrors the source tree below the output directory. Flat names keep every emitted module
 * next to the others, so a module's `import.meta` points at the folder that holds its `serverFiles`, and installed-package
 * externals relative to the output directory resolve from every module. Deep package-manager store paths are shortened
 * with a stable digest to stay within common filesystem filename limits without colliding on a shared prefix. With a
 * `serverOutputRoot` ({@link getServerOutputRoot}), a module outside it is named after its package source key, and the
 * entry of an `ssr: true` package specifier after the source key of the file it resolved to, behind `ssr-script-`.
 */
function flattenPreservedModuleFileNames(
	pattern: string,
	fixedEntryFiles: Readonly<Record<string, string>> = {},
	serverOutputRoot?: string,
): (chunk: PreRenderedChunk) => string {
	const sourceName = (chunk: PreRenderedChunk): string => {
		const ssrScript = chunk.facadeModuleId ? ssrScriptEntryFile(chunk.facadeModuleId) : undefined;
		if (serverOutputRoot && ssrScript !== undefined) {
			const key = findSourceKey(serverOutputRoot, ssrScript);
			return `ssr-script-${key?.replace(/\.[^./]+$/u, '') ?? path.basename(ssrScript)}`;
		}
		return (
			(serverOutputRoot && chunk.facadeModuleId
				? findPackageModuleName(serverOutputRoot, fromRolldownModuleId(chunk.facadeModuleId))
				: undefined) ?? chunk.name
		);
	};
	return (chunk) =>
		(chunk.isEntry ? fixedEntryFiles[chunk.name] : undefined) ??
		pattern.replaceAll('[name]', () => flattenPreservedModuleName(sourceName(chunk)));
}

/**
 * Names a sourcemap source outside `serverOutputRoot` by its package source key, so a stack trace reads
 * `package:<name>@<version>/<path>` and the map holds no path of the build machine. Sources inside the root keep
 * their path relative to the map.
 */
function createServerSourcemapPathTransform(
	serverOutputRoot: string,
): NonNullable<OutputOptions['sourcemapPathTransform']> {
	return (source, sourcemapPath) => {
		const file = path.resolve(path.dirname(path.fromNative(sourcemapPath)), source);
		const key = findSourceKey(serverOutputRoot, file);
		return key !== undefined && isPackageSourceKey(key) ? key : source;
	};
}

/**
 * Sanitizes the name Rolldown gives a preserved module before it fills `[name]`.
 *
 * @remarks
 * A module on another drive than `preserveModulesRoot` has no path relative to it, and Rolldown names it with a
 * `../` prefix that it rejects as a `[name]` substitution before `entryFileNames` can rewrite it. The prefix is
 * dropped here, along with the characters Rolldown's default sanitizer removes.
 */
function sanitizePreservedModuleName(name: string): string {
	return name.replace(/^(?:\.\.?\/)+/u, '').replaceAll(/[\0?*:]/gu, '_');
}

/**
 * Names the chunk of the installed package a module belongs to, or nothing for app code.
 *
 * @remarks
 * The package is the one at the last `node_modules` segment, so a pnpm store path and a nested install both resolve to
 * the package that owns the module.
 */
export function getInstalledPackageChunkName(moduleId: string): string | null {
	const marker = 'node_modules/';
	const normalized = moduleId.replaceAll('\\', '/');
	const index = normalized.lastIndexOf(marker);
	if (index === -1) return null;
	const [first, second] = normalized.slice(index + marker.length).split('/');
	if (!first) return null;
	const packageName = first.startsWith('@') && second ? `${first.slice(1)}-${second}` : first;
	return `vendor-${packageName}`;
}

export function getEcopagesPackageChunkName(moduleId: string): string | null {
	const file = fileFromRolldownModuleId(moduleId);
	const packageName = file && publishedEcopagesPackageOf(file);
	return packageName ? `vendor-ecopages-${packageName.slice(ECOPAGES_PACKAGE_SCOPE.length)}` : null;
}

/** The modules of one chunking pass an entry reaches through static imports, and the ones it does not. */
type EntryReach = { loaded: Set<string>; unloaded: Set<string> };

/**
 * One {@link EntryReach} per chunking context.
 *
 * @remarks
 * Rolldown's `ChunkingContext` exposes a module's info but not the list of entries, so the reach cannot be computed
 * up front. It grows with the questions asked instead. A context lives for one chunking pass, one per build, and
 * the module graph does not change within it, so what is learned stays true until the context is collected.
 */
const entryReachByContext = new WeakMap<ChunkingContext, EntryReach>();

/**
 * Marks every module an entry reaches through static imports as loaded with an entry.
 */
function markReachedFrom(entryId: string, reach: EntryReach, context: ChunkingContext): void {
	const pending = [entryId];
	while (pending.length > 0) {
		const id = pending.pop()!;
		if (reach.loaded.has(id)) continue;
		reach.loaded.add(id);
		const info = context.getModuleInfo(id);
		if (info) pending.push(...info.importedIds);
	}
}

/**
 * Whether a module is loaded together with an entry, that is, an entry reaches it through static imports alone.
 *
 * @remarks
 * A module that only `import()` reaches, directly or through modules that only `import()` reaches, loads on demand,
 * also when it is an entry only because a plugin exposed that import.
 * The search runs backwards over the static importers, so a module imported both ways counts as loaded with an
 * entry. Reaching an entry marks everything it imports statically, and a search that finds none marks every module
 * it visited as not loaded, so each module is walked once per pass however many modules ask. Rolldown reuses the
 * module info it returns for the whole chunking pass, so the module graph is read as is.
 */
function isLoadedWithEntry(moduleId: string, context: ChunkingContext, exposedModules: ReadonlySet<string>): boolean {
	let reach = entryReachByContext.get(context);
	if (!reach) {
		reach = { loaded: new Set(), unloaded: new Set() };
		entryReachByContext.set(context, reach);
	}
	if (reach.loaded.has(moduleId)) return true;
	if (reach.unloaded.has(moduleId)) return false;
	const visited = new Set<string>();
	const pending = [moduleId];
	while (pending.length > 0) {
		const id = pending.pop()!;
		if (visited.has(id)) continue;
		if (reach.loaded.has(id)) return true;
		if (reach.unloaded.has(id)) continue;
		visited.add(id);
		const info = context.getModuleInfo(id);
		if (!info) continue;
		if (info.isEntry && !exposedModules.has(id)) {
			markReachedFrom(id, reach, context);
			return true;
		}
		pending.push(...info.importers);
	}
	for (const id of visited) reach.unloaded.add(id);
	return false;
}

/**
 * Names the chunk group of a module, or nothing when the module stays with default chunking.
 *
 * @remarks
 * Ecopages groups capture only their own modules. Rolldown's recursive grouping could put core in the chunk of
 * a package that imports it before core gets a chunk of its own. Excluding entry modules keeps package scripts'
 * top-level work in the entry that the Page loads and navigation reruns.
 *
 * A module that only `import()` reaches is left out as well. In the group of the package that loads it, the
 * package chunk would import its dependencies statically and every page would fetch them before the module is
 * needed; left out, it gets a chunk that loads on demand and the package chunk keeps the `import()`.
 */
function createGroupName(
	chunkName: (moduleId: string) => string | null,
	exposedModules: ReadonlySet<string>,
): (id: string, context: ChunkingContext) => string | null {
	return (id, context) => {
		const name = chunkName(id);
		if (!name || context.getModuleInfo(id)?.isEntry) return null;
		return isLoadedWithEntry(id, context, exposedModules) ? name : null;
	};
}

function buildRolldownOutputOptions(
	options: BuildOptions,
	outdir: string,
	exposedModules: ReadonlySet<string>,
): OutputOptions {
	const entryFileNames = resolveRolldownEntryFileNames(options);
	const serverOutputRoot = getServerOutputRoot(options);
	return {
		dir: outdir,
		format: mapRolldownFormat(options.format),
		minify: !!options.minify,
		entryFileNames: options.preserveModules
			? flattenPreservedModuleFileNames(
					entryFileNames,
					options.serverGraph ? FIXED_SERVER_GRAPH_ENTRY_FILES : undefined,
					serverOutputRoot,
				)
			: entryFileNames,
		chunkFileNames: '[name]-[hash].js',
		assetFileNames: '[name]-[hash][extname]',
		...(options.preserveModules
			? {
					preserveModules: true,
					sanitizeFileName: sanitizePreservedModuleName,
					...(options.preserveModulesRoot
						? { preserveModulesRoot: path.toNative(options.preserveModulesRoot) }
						: {}),
				}
			: {}),
		sourcemap: mapRolldownSourcemap(options.sourcemap),
		...(serverOutputRoot ? { sourcemapPathTransform: createServerSourcemapPathTransform(serverOutputRoot) } : {}),
		...(shouldDisableRolldownCodeSplitting(options) ? { codeSplitting: false } : {}),
		...(options.packageChunks && options.splitting !== false
			? {
					codeSplitting: {
						groups: [
							{
								name: createGroupName(getEcopagesPackageChunkName, exposedModules),
								minSize: 0,
								includeDependenciesRecursively: false,
							},
							{
								name: createGroupName(getInstalledPackageChunkName, exposedModules),
								minSize: options.packageChunks.minSize,
							},
						],
					},
				}
			: {}),
	};
}

/**
 * Translates a {@link BuildOptions} into Rolldown's `InputOptions` and
 * `OutputOptions`. Always maps eco plugins via the bridge, which runs every
 * plugin `setup`. `records` receives what those plugins declare about the modules.
 */
export async function resolveRolldownOptions(
	options: BuildOptions,
	contextRoot: string,
	outdir: string,
	appRootRequireCache: Map<string, NodeJS.Require>,
	records: BuildModuleRecords,
): Promise<ResolvedRolldownOptions> {
	const rolldownPlatform = options.environment === 'browser' ? 'browser' : 'node';
	const external = createExternalMatcher(options, appRootRequireCache);
	return {
		inputOptions: await buildRolldownInputOptions(
			options,
			contextRoot,
			outdir,
			external,
			rolldownPlatform,
			records,
		),
		outputOptions: buildRolldownOutputOptions(options, outdir, records.exposed.modules),
	};
}

/**
 * Whether Rolldown put a content hash in the name of this output.
 *
 * @remarks
 * Chunks that are not entries use `chunkFileNames` (`[name]-[hash].js`), and entries only hash when the request's
 * naming template has `[hash]`. A named asset follows `assetFileNames` (`[name]-[hash][extname]`), so it counts
 * when its file name is its own name plus a hash; an asset emitted with a fixed `fileName` does not. Source maps
 * are decided with their chunk by {@link isHashedSourceMap}.
 */
function isContentHashedOutput(entry: RolldownOutput['output'][number], entryNamingHashed: boolean): boolean {
	if (entry.type === 'chunk') return entry.isEntry ? entryNamingHashed : true;

	const fileName = path.basename(entry.fileName);
	return entry.names.some((name) => {
		const extension = path.extname(name);
		const stem = path.basename(name, extension);
		return (
			fileName.startsWith(`${stem}-`) &&
			fileName.endsWith(extension) &&
			/^[A-Za-z0-9_-]+$/u.test(fileName.slice(stem.length + 1, fileName.length - extension.length))
		);
	});
}

/** A `.map` file is as content-hashed as the output it describes. */
function isHashedSourceMap(fileName: string, hashedFileNames: ReadonlySet<string>): boolean {
	return fileName.endsWith('.map') && hashedFileNames.has(fileName.slice(0, -'.map'.length));
}

/**
 * Returns the source file path of a bundled module, or nothing for a virtual module.
 */
function sourceModulePath(moduleId: string, root: string): string[] {
	if (moduleId.startsWith('\0')) return [];
	const filePath = moduleId.startsWith('file:') ? path.fromFileUrl(moduleId) : moduleId;
	return path.isAbsolute(filePath) ? [resolveBuildEntryPath(moduleVariantFile(filePath), root)] : [];
}

/** Maps a Rolldown `output` to the output fields of a {@link BuildSuccess}. */
export function buildResultFromRolldownOutput(
	output: RolldownOutput,
	outdir: string,
	contextRoot: string,
	dependencyGraph: BuildDependencyGraph,
	entrypoints: BuildOptions['entrypoints'],
	naming?: BuildOptions['naming'],
	includeContent = false,
	exposedImports: ExposedImports['imports'] = [],
): Pick<BuildSuccess, 'success' | 'outputs' | 'dependencyGraph' | 'outputGraph' | 'entryOutputs' | 'exposedImports'> {
	const entryNamingHashed = Boolean(naming?.includes('[hash]'));
	const hashedFileNames = new Set(
		output.output.filter((entry) => isContentHashedOutput(entry, entryNamingHashed)).map((entry) => entry.fileName),
	);
	const outputs: BuildOutput[] = output.output.map((entry) => {
		const contentHashed = hashedFileNames.has(entry.fileName) || isHashedSourceMap(entry.fileName, hashedFileNames);
		const normalized: BuildOutput = {
			path: normalizeOutputPath(entry.fileName, outdir),
			contentHashed,
		};
		if (includeContent) normalized.content = entry.type === 'chunk' ? entry.code : entry.source;
		return normalized;
	});

	const chunks = output.output.filter((entry): entry is OutputChunk => entry.type === 'chunk');

	const chunkNames = new Set(chunks.map((chunk) => chunk.fileName));
	const outputImport = (id: string) => (chunkNames.has(id) ? normalizeOutputPath(id, outdir) : id);
	const outputGraph = Object.fromEntries(
		chunks.map((chunk) => [
			normalizeOutputPath(chunk.fileName, outdir),
			{
				fileName: normalizeOutputPath(chunk.fileName, outdir),
				imports: chunk.imports.map(outputImport),
				dynamicImports: chunk.dynamicImports.map(outputImport),
				isEntry: chunk.isEntry,
				facadeModuleId: chunk.facadeModuleId ? resolveBuildEntryPath(chunk.facadeModuleId, contextRoot) : null,
				modules: Object.keys(chunk.modules).flatMap((moduleId) => sourceModulePath(moduleId, contextRoot)),
			},
		]),
	);

	const entryOutputs: Record<string, string> = {};
	const outputByModule = new Map<string, string>();
	const requestedEntries = resolveRequestedBuildEntries(entrypoints, contextRoot);
	for (const chunk of chunks) {
		if (!chunk.isEntry || !chunk.facadeModuleId) {
			continue;
		}
		const output = normalizeOutputPath(chunk.fileName, outdir);
		outputByModule.set(chunk.facadeModuleId, output);
		recordBuildEntryOutput(entryOutputs, output, {
			facadeModuleId: resolveBuildEntryPath(chunk.facadeModuleId, contextRoot),
			chunkName: chunk.name,
			requestedEntries,
		});
	}

	return {
		success: true,
		outputs,
		dependencyGraph,
		outputGraph,
		entryOutputs,
		exposedImports: exposedImports.flatMap(({ importer, specifier, moduleId }) => {
			const output = outputByModule.get(moduleId);
			return output ? [{ importer: importer.replace(/[?#].*$/u, ''), specifier, output }] : [];
		}),
	};
}
