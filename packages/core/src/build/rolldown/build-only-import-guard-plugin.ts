import { createRequire } from 'node:module';
import type { RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { findPackageRoot, readPackageIdentity } from '../../utils/package-path.ts';
import { isGeneratedFileModule } from '../../utils/file-roles.ts';
import { ECOPAGES_PACKAGE_SCOPE, NATIVE_MODULE_PATTERN } from './ecopages-packages.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';
import { ssrScriptEntryFile } from './ssr-script-entries-plugin.ts';

/**
 * Packages a production start must not load: bundlers, parsers, image and CSS tooling, the MDX compiler and
 * dev-only packages, as name globs.
 *
 * @remarks
 * The one list: `scripts/check-portability.ts` walks the serve entries against it, and the `start-closure-e2e`
 * resolve hook (`e2e/utils/forbid-build-packages.mjs`) reads it too.
 */
const BUILD_ONLY_PACKAGES: readonly string[] = JSON.parse(
	fileSystem.readFileSync(path.fromFileUrl(new URL('../build-only-packages.json', import.meta.url))).toString(),
);

/** A module the guard reads the imports of; the config may import other files, such as JSON. */
const SCRIPT_MODULE_PATTERN = /^[^\0].*\.(?:[cm]?[jt]s|[jt]sx)$/u;

function packageNameOf(specifier: string): string {
	const segments = specifier.split('/');
	return specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]!;
}

function isBareSpecifier(specifier: string): boolean {
	return !/^[./\\\0#]/u.test(specifier) && !/^[a-z][a-z0-9+.-]*:/iu.test(specifier);
}

function isBuildOnlyPackage(specifier: string): boolean {
	const name = packageNameOf(specifier);
	return BUILD_ONLY_PACKAGES.some((pattern) => path.matchesGlob(name, pattern));
}

/** The value imports of `file`: static imports, re-exports and `import()` of a literal, without type-only ones. */
function valueImportsOf(file: string): string[] {
	const source = fileSystem.readFileSync(file).toString();
	const { module } = parseModuleSource(file, source);
	return [
		...module.staticImports
			.filter((entry) => entry.entries.length === 0 || entry.entries.some((imported) => !imported.isType))
			.map((entry) => entry.moduleRequest.value),
		...module.staticExports.flatMap((entry) =>
			entry.entries.flatMap((exported) =>
				exported.moduleRequest && !exported.isType ? [exported.moduleRequest.value] : [],
			),
		),
		...module.dynamicImports.flatMap(
			({ moduleRequest }) =>
				/^(['"`])([^'"`$]*)\1$/u.exec(source.slice(moduleRequest.start, moduleRequest.end))?.[2] ?? [],
		),
	];
}

function resolveFrom(specifier: string, importer: string): string | undefined {
	try {
		return path.fromNative(createRequire(importer).resolve(specifier));
	} catch {
		return undefined;
	}
}

/** What each installed module a walk started from reaches: the packages after it, or `undefined` for none. */
type ReachCache = Map<string, string[] | undefined>;

/**
 * The Ecopages packages, then the build-only package, that `specifier` reaches when `importer` imports it, or
 * `undefined` when it reaches none.
 *
 * @remarks
 * The graph keeps Ecopages packages external, so the build sees only the import of one: this walks the installed
 * package's modules, through the Ecopages packages they import, and stops at any other package. `cache` keeps one
 * walk per installed module for the build.
 */
function findBuildOnlyReach(specifier: string, importer: string, cache: ReachCache): string[] | undefined {
	const entry = resolveFrom(specifier, importer);
	if (!entry) return undefined;
	const reach = findBuildOnlyReachFrom(entry, cache);
	return reach && [specifier, ...reach];
}

/** The packages after the installed module `entry`, up to the build-only one, or `undefined` when it reaches none. */
function findBuildOnlyReachFrom(entry: string, cache: ReachCache): string[] | undefined {
	if (!cache.has(entry)) cache.set(entry, walkBuildOnlyReach(entry));
	return cache.get(entry);
}

function walkBuildOnlyReach(entry: string): string[] | undefined {
	const hops = new Map<string, string[]>([[entry, []]]);
	const queue = [entry];
	for (let index = 0; index < queue.length; index += 1) {
		const file = queue[index]!;
		if (!NATIVE_MODULE_PATTERN.test(file)) continue;
		for (const imported of valueImportsOf(file)) {
			if (imported.startsWith('node:')) continue;
			if (isBareSpecifier(imported) && isBuildOnlyPackage(imported)) return [...hops.get(file)!, imported];
			if (isBareSpecifier(imported) && !imported.startsWith(ECOPAGES_PACKAGE_SCOPE)) continue;
			const target = isBareSpecifier(imported)
				? resolveFrom(imported, file)
				: path.resolve(path.dirname(file), imported);
			if (!target || hops.has(target) || !fileSystem.exists(target)) continue;
			hops.set(target, isBareSpecifier(imported) ? [...hops.get(file)!, imported] : hops.get(file)!);
			queue.push(target);
		}
	}
	return undefined;
}

/**
 * Fails the server graph build when app code reaches a build-only package through the config module or through an
 * Ecopages build entry, naming the chain.
 *
 * @remarks
 * The config is build input: it imports the Integrations' and Processors' build entries and whatever the build
 * needs, such as Markdown plugins. A start loads every module app code reaches, so an app module that imports the
 * config would load that tooling at start. The chain runs from an entry of the graph, through the config, to the first
 * build-only package it reaches: an import of one, or one an imported Ecopages package reaches. An app module that
 * imports an Ecopages export reaching a build-only package, such as a Processor's main entry, fails the same way,
 * since a start would load that tooling too; an Ecopages runtime export reaches none. A build-only package app code
 * imports itself is its own choice and passes, and so do the core exports the graph binds (`boundSpecifiers`). Imports
 * are read from the modules' sources: the graph may keep a package external before any plugin sees the import.
 *
 * A Generated File is not app code a start loads: the build runs it and a server serves the file it wrote, never the
 * module. So both walks start from the start entries but Generated Files, and a module only a Generated File
 * reaches, such as one that parses MDX for a Markdown twin, may reach build-only packages. The walk starts from the
 * start entries rather than from every entry of the graph because the graph makes each module an entry of its own,
 * and fails when one of them is not in the graph, rather than check less.
 */
export function createBuildOnlyImportGuardPlugin(options: {
	appRoot: string;
	configModule?: string;
	boundSpecifiers?: ReadonlyMap<string, unknown>;
	/** The modules a start loads first: the server entry and every route, view and script entry. */
	startEntries: () => readonly string[];
}): RolldownPlugin {
	const configFile =
		options.configModule && fileSystem.exists(options.configModule)
			? fileSystem.realpath(options.configModule)
			: undefined;
	const display = (file: string) => path.relative(options.appRoot, file);
	const describe = (modules: string[], packages: string[]) => {
		const [first, ...rest] = [
			...modules.map((id) => display(ssrScriptEntryFile(id) ?? fromRolldownModuleId(id))),
			...packages,
		];
		return `${first} imports ${rest.join(', which imports ')}`;
	};
	return {
		name: 'ecopages-server-graph-build-only-guard',
		buildEnd(error) {
			if (error) return;
			const importsOf: ImportsOf = (id) => {
				const info = this.getModuleInfo(id);
				return (info ? [...info.importedIds, ...info.dynamicallyImportedIds] : []).filter(
					(imported) => imported.startsWith('\0') || path.isAbsolute(fromRolldownModuleId(imported)),
				);
			};
			const idsByFile = new Map(
				[...this.getModuleIds()].map((id) => [
					path.normalize(ssrScriptEntryFile(id) ?? fromRolldownModuleId(id)),
					id,
				]),
			);
			const roots = options
				.startEntries()
				.map((file) => {
					const id =
						idsByFile.get(path.normalize(file)) ??
						(fileSystem.exists(file) ? idsByFile.get(fileSystem.realpath(file)) : undefined);
					if (!id)
						throw new Error(`The build-only import guard found no module for the start entry ${file}.`);
					return id;
				})
				.filter((id) => !isGeneratedFileModule(fromRolldownModuleId(id)));
			const entries = roots.filter((id) => fromRolldownModuleId(id) !== configFile);
			const appChain = configFile
				? findChainTo(entries, (id) => fromRolldownModuleId(id) === configFile, importsOf)
				: undefined;
			const reachCache: ReachCache = new Map();
			const reach = appChain && findConfigBuildOnlyReach(appChain.at(-1)!, importsOf, reachCache);
			if (appChain && reach) {
				this.error(
					`${describe([...appChain, ...reach.modules], reach.packages)}. A production start loads every module app code imports, so it would load this build-only package. Move the values app code shares with ${display(configFile!)} into a module of their own, and import that module from both.`,
				);
			}
			const direct = findEcopagesBuildEntryImport(
				reachableFrom(roots, importsOf),
				configFile,
				options.boundSpecifiers,
				reachCache,
			);
			if (!direct) return;
			const chain = findChainTo(entries, (id) => id === direct.importer, importsOf) ?? [direct.importer];
			this.error(
				`${describe(chain, direct.packages)}. A production start loads every module app code imports, so it would load this build-only package. ${direct.packages[0]} is a build entry: import the value from a runtime export of the package, or move it into a module of the app.`,
			);
		},
	};
}

/**
 * The first module of the graph, outside the config, that imports an Ecopages export reaching a build-only package,
 * with the packages from that export to the build-only one.
 */
function findEcopagesBuildEntryImport(
	moduleIds: Iterable<string>,
	configFile: string | undefined,
	boundSpecifiers: ReadonlyMap<string, unknown> | undefined,
	reachCache: ReachCache,
): { importer: string; packages: string[] } | undefined {
	for (const id of moduleIds) {
		const ssrScript = ssrScriptEntryFile(id);
		if (ssrScript !== undefined) {
			const reach = findBuildOnlyReachFrom(ssrScript, reachCache);
			const packageRoot = findPackageRoot(ssrScript);
			const name = packageRoot && readPackageIdentity(path.join(packageRoot, 'package.json'))?.name;
			if (reach && name) return { importer: id, packages: [name, ...reach] };
			continue;
		}
		const file = fromRolldownModuleId(id);
		if (file === configFile || !path.isAbsolute(file) || !SCRIPT_MODULE_PATTERN.test(file)) continue;
		for (const specifier of valueImportsOf(file)) {
			if (!specifier.startsWith(ECOPAGES_PACKAGE_SCOPE) || boundSpecifiers?.has(specifier)) continue;
			const packages = findBuildOnlyReach(specifier, file, reachCache);
			if (packages) return { importer: id, packages };
		}
	}
	return undefined;
}

/** The modules the graph builds that a module imports; an external one has a bare or relative id. */
type ImportsOf = (id: string) => string[];

/** The entries and every module they import, directly or not. */
function reachableFrom(entries: string[], importsOf: ImportsOf): Set<string> {
	const reached = new Set(entries);
	for (const id of reached) {
		for (const imported of importsOf(id)) reached.add(imported);
	}
	return reached;
}

/** The module ids from an app entry to the first module `isTarget` accepts, that one last, or `undefined` for none. */
function findChainTo(entries: string[], isTarget: (id: string) => boolean, importsOf: ImportsOf): string[] | undefined {
	const atEntry = entries.find(isTarget);
	if (atEntry) return [atEntry];
	const parents = new Map<string, string | undefined>(entries.map((id) => [id, undefined]));
	const queue = [...entries];
	for (let index = 0; index < queue.length; index += 1) {
		for (const imported of importsOf(queue[index]!)) {
			if (parents.has(imported)) continue;
			parents.set(imported, queue[index]);
			if (!isTarget(imported)) {
				queue.push(imported);
				continue;
			}
			const chain: string[] = [];
			for (let id: string | undefined = imported; id; id = parents.get(id)) chain.unshift(id);
			return chain;
		}
	}
	return undefined;
}

/**
 * The first build-only package the config's closure reaches: the graph modules after the config that lead to the
 * import, and the packages from the imported one to the build-only one.
 */
function findConfigBuildOnlyReach(
	configId: string,
	importsOf: ImportsOf,
	reachCache: ReachCache,
): { modules: string[]; packages: string[] } | undefined {
	const chains = new Map<string, string[]>([[configId, []]]);
	const queue = [configId];
	for (let index = 0; index < queue.length; index += 1) {
		const id = queue[index]!;
		const file = fromRolldownModuleId(id);
		const bareImports = SCRIPT_MODULE_PATTERN.test(file) ? valueImportsOf(file).filter(isBareSpecifier) : [];
		for (const specifier of bareImports) {
			const packages = isBuildOnlyPackage(specifier)
				? [specifier]
				: specifier.startsWith(ECOPAGES_PACKAGE_SCOPE)
					? findBuildOnlyReach(specifier, file, reachCache)
					: undefined;
			if (packages) return { modules: chains.get(id)!, packages };
		}
		for (const imported of importsOf(id)) {
			if (chains.has(imported)) continue;
			chains.set(imported, [...chains.get(id)!, imported]);
			queue.push(imported);
		}
	}
	return undefined;
}
