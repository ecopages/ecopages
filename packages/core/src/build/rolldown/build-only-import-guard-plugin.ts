import { createRequire } from 'node:module';
import type { RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { ECOPAGES_PACKAGE_SCOPE, NATIVE_MODULE_PATTERN } from './ecopages-packages.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';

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

/**
 * The Ecopages packages, then the build-only package, that `specifier` reaches when `importer` imports it, or
 * `undefined` when it reaches none.
 *
 * @remarks
 * The graph keeps Ecopages packages external, so the build sees only the import of one: this walks the installed
 * package's modules, through the Ecopages packages they import, and stops at any other package.
 */
function findBuildOnlyReach(specifier: string, importer: string): string[] | undefined {
	const entry = resolveFrom(specifier, importer);
	if (!entry) return undefined;
	const hops = new Map<string, string[]>([[entry, [specifier]]]);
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
 * Fails the server graph build when app code imports the config module and, through it, a build-only package,
 * naming the chain.
 *
 * @remarks
 * The config is build input: it imports the Integrations' and Processors' build entries and whatever the build
 * needs, such as Markdown plugins. A start loads every module app code reaches, so an app module that imports the
 * config would load that tooling at start. The chain runs from an entry of the graph other than the config, through
 * the config, to the first build-only package it reaches: an import of one, or one an imported Ecopages package
 * reaches. A build-only package app code imports itself is its own choice and passes. Imports are read from the
 * modules' sources: the graph may keep a package external before any plugin sees the import.
 */
export function createBuildOnlyImportGuardPlugin(options: { appRoot: string; configModule: string }): RolldownPlugin {
	const configFile = fileSystem.realpath(options.configModule);
	const display = (file: string) => path.relative(options.appRoot, file);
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
			const entries = [...this.getModuleIds()].filter(
				(id) => this.getModuleInfo(id)?.isEntry && fromRolldownModuleId(id) !== configFile,
			);
			const appChain = findChainToConfig(entries, configFile, importsOf);
			if (!appChain) return;
			const reach = findConfigBuildOnlyReach(appChain.at(-1)!, importsOf);
			if (!reach) return;
			const [first, ...rest] = [
				...appChain.map((id) => display(fromRolldownModuleId(id))),
				...reach.modules.map((id) => display(fromRolldownModuleId(id))),
				...reach.packages,
			];
			this.error(
				`${first} imports ${rest.join(', which imports ')}. A production start loads every module app code imports, so it would load this build-only package. Move the values app code shares with ${display(configFile)} into a module of their own, and import that module from both.`,
			);
		},
	};
}

/** The modules the graph builds that a module imports; an external one has a bare or relative id. */
type ImportsOf = (id: string) => string[];

/** The module ids from an app entry to the config module, config last, or `undefined` when no app module imports it. */
function findChainToConfig(entries: string[], configFile: string, importsOf: ImportsOf): string[] | undefined {
	const parents = new Map<string, string | undefined>(entries.map((id) => [id, undefined]));
	const queue = [...entries];
	for (let index = 0; index < queue.length; index += 1) {
		for (const imported of importsOf(queue[index]!)) {
			if (parents.has(imported)) continue;
			parents.set(imported, queue[index]);
			if (fromRolldownModuleId(imported) !== configFile) {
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
					? findBuildOnlyReach(specifier, file)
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
