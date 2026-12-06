import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { Plugin as RolldownPlugin } from 'rolldown';
import { toPackageRootSpecifier } from '../../plugins/package-specifier.ts';
import { isNodeBuiltinSpecifier } from '../../utils/node-builtin.ts';
import { fromRolldownModuleId, toRolldownModuleId } from '../rolldown/rolldown-module-id.ts';

/** An import the server graph leaves for the runtime, and where it resolves from. */
export type StandaloneRoot = {
	specifier: string;
	/** The file the import resolves from: the importing module, or a file in the app root. */
	importer: string;
};

/** One installed package, as read from its folder. */
export type InstalledPackage = {
	name: string;
	version: string;
	/** The package's real folder. */
	dir: string;
	/** Whether the folder is a workspace package's own, outside any `node_modules`, whose TypeScript the copy compiles. */
	workspace: boolean;
};

/** Where one package is copied: `path` names its folder below the graph's `node_modules`, such as `a/node_modules/b`. */
export type StandalonePlacement = InstalledPackage & { path: string };

export type StandalonePlan = {
	placements: StandalonePlacement[];
	/** The package each root import resolves to, by specifier. */
	roots: ReadonlyMap<string, InstalledPackage>;
};

export type PlanStandalonePackagesOptions = {
	roots: readonly StandaloneRoot[];
	/** Packages to copy with their manifest dependencies although no import names them, resolved from `rootDir`. */
	include: readonly string[];
	rootDir: string;
	/**
	 * The condition sets to scan the packages with, one scan each: those of every runtime that may run the graph, so a
	 * file only one of them loads, such as a `bun` export, is reached.
	 */
	conditionSets: readonly (readonly string[])[];
};

const ROOT_PREFIX = '\0eco-standalone-root:';
const LOADABLE_MODULE = /\.(?:[cm]?[jt]s|[jt]sx|json)$/u;
/** A literal `import.meta.resolve()` or `require.resolve()`, which names a file the module reads without importing it. */
const RESOLVE_CALL = /\b(?:import\.meta|require)\.resolve\(\s*(['"])([^'"\n]+)\1/gu;

/**
 * Chooses the packages a standalone build copies into the server graph's `node_modules`, and where each goes.
 *
 * @remarks
 * Whole packages, chosen by walking the import graph from the graph's package imports: each condition set runs one
 * Rolldown scan with nothing external but built-ins, so every literal `import`, `import()` and `require()` of every
 * reached module counts, in TypeScript packages too. So does the module a literal `import.meta.resolve()` or
 * `require.resolve()` names, which a package imports by the URL it resolves, with what it imports in turn. Each reached
 * package then brings the installed packages it may load by a computed name ({@link loadedByComputedName}), with
 * their manifest dependencies, and each package of `include` brings its manifest dependencies. A package is identified by name and version, so two
 * folders of one version, such as two pnpm peer variants, are one package.
 *
 * The layout is npm's hoisted one: the first version of a name reached goes to the top, and another version of it
 * goes below the `node_modules` of the package that imports it, so each package resolves the version it was built
 * with.
 *
 * @throws When two versions of one name are both imported by the graph itself, which only the top folder serves;
 * when a root import resolves to nothing; or when a reached file lies in no package or in a Plug'n'Play archive.
 */
export async function planStandalonePackages(options: PlanStandalonePackagesOptions): Promise<StandalonePlan> {
	const packages = new PackageIndex();
	const dependencies = new Map<string, Set<InstalledPackage>>();
	const addDependency = (from: InstalledPackage, to: InstalledPackage) => {
		if (identity(from) === identity(to)) return;
		let set = dependencies.get(identity(from));
		if (!set) dependencies.set(identity(from), (set = new Set()));
		set.add(to);
	};
	const rootPackages = new Map<string, Map<string, InstalledPackage>>();
	const unresolved: StandaloneRoot[] = [];
	if (options.roots.length > 0) {
		for (const conditionNames of options.conditionSets) {
			await scanRoots(options.roots, conditionNames, packages, { rootPackages, unresolved }, addDependency);
		}
	}
	const roots = selectRootPackages(rootPackages, unresolved);

	const reached = new Map<string, InstalledPackage>();
	const reach = (pkg: InstalledPackage, manifestClosure: boolean) => {
		if (reached.has(identity(pkg))) return;
		reached.set(identity(pkg), pkg);
		const manifest = readManifest(pkg.dir);
		for (const name of loadedByComputedName(manifest)) {
			const installed = findInstalledPackage(name, pkg.dir, packages);
			if (installed) {
				addDependency(pkg, installed);
				reach(installed, true);
			}
		}
		if (manifestClosure) {
			for (const name of Object.keys(manifest.dependencies ?? {})) {
				const dependency = findInstalledPackage(name, pkg.dir, packages);
				if (!dependency) {
					throw new Error(`${pkg.name}@${pkg.version} depends on ${name}, which is not installed beside it.`);
				}
				addDependency(pkg, dependency);
				reach(dependency, true);
			}
		}
		for (const dependency of dependencies.get(identity(pkg)) ?? []) reach(dependency, manifestClosure);
	};
	for (const pkg of roots.values()) reach(pkg, false);
	for (const name of options.include) {
		const pkg = findInstalledPackage(name, options.rootDir, packages);
		if (!pkg) {
			throw new Error(
				`build.standalone.include names ${name}, which is not installed in ${options.rootDir}/node_modules.`,
			);
		}
		reach(pkg, true);
	}

	return { placements: place([...roots.values(), ...includedRoots(options, packages)], dependencies), roots };
}

/**
 * The packages `manifest` names that its package may load by a name no import writes literally: its optional
 * dependencies, which is how a native package names the platform package it loads, and its required peers, which a
 * package such as a renderer loads from the app's install with `createRequire`.
 */
function loadedByComputedName(manifest: PackageManifest): string[] {
	const requiredPeers = Object.keys(manifest.peerDependencies ?? {}).filter(
		(name) => manifest.peerDependenciesMeta?.[name]?.optional !== true,
	);
	return [...Object.keys(manifest.optionalDependencies ?? {}), ...requiredPeers];
}

function includedRoots(options: PlanStandalonePackagesOptions, packages: PackageIndex): InstalledPackage[] {
	return options.include.map((name) => findInstalledPackage(name, options.rootDir, packages)!);
}

/** Scans from the roots under `conditionNames`, recording each root's package and each package-to-package import. */
async function scanRoots(
	roots: readonly StandaloneRoot[],
	conditionNames: readonly string[],
	packages: PackageIndex,
	found: { rootPackages: Map<string, Map<string, InstalledPackage>>; unresolved: StandaloneRoot[] },
	addDependency: (from: InstalledPackage, to: InstalledPackage) => void,
): Promise<void> {
	const { scan } = await import('rolldown/experimental');
	const byImporter = new Map<string, string[]>();
	for (const root of roots) {
		const specifiers = byImporter.get(root.importer) ?? [];
		specifiers.push(root.specifier);
		byImporter.set(root.importer, specifiers);
	}
	const importers = [...byImporter.keys()];
	const input = Object.fromEntries(importers.map((_importer, index) => [`root-${index}`, `${ROOT_PREFIX}${index}`]));
	const rootOf = (specifier: string, file: string) => {
		const pkg = packages.of(file);
		const name = toPackageRootSpecifier(specifier);
		const versions = found.rootPackages.get(name) ?? new Map<string, InstalledPackage>();
		versions.set(identity(pkg), pkg);
		found.rootPackages.set(name, versions);
	};
	const plugin: RolldownPlugin = {
		name: 'ecopages-standalone-scan',
		resolveId: {
			async handler(source, importer, extraOptions) {
				if (source.startsWith(ROOT_PREFIX)) return source;
				if (isNodeBuiltinSpecifier(source)) return { id: source, external: true };
				const rootIndex = importer?.startsWith(ROOT_PREFIX) ? Number(importer.slice(ROOT_PREFIX.length)) : -1;
				const from = rootIndex >= 0 ? toRolldownModuleId(importers[rootIndex]!) : importer;
				const resolved = await this.resolve(source, from, { ...extraOptions, skipSelf: true });
				if (resolved === null || resolved.external || resolved.id.startsWith('\0')) {
					if (rootIndex >= 0) found.unresolved.push({ specifier: source, importer: importers[rootIndex]! });
					return { id: source, external: true };
				}
				const file = fromRolldownModuleId(resolved.id).replace(/[?#].*$/u, '');
				if (rootIndex >= 0) rootOf(source, file);
				else if (importer) addDependency(packages.of(fromRolldownModuleId(importer)), packages.of(file));
				return LOADABLE_MODULE.test(file) ? resolved : { id: resolved.id, external: true };
			},
		},
		async transform(code, id) {
			const importer = fromRolldownModuleId(id);
			for (const [, , specifier] of code.matchAll(RESOLVE_CALL)) {
				if (specifier!.startsWith('.') || isNodeBuiltinSpecifier(specifier!)) continue;
				const resolved = await this.resolve(specifier!, id, { skipSelf: true });
				if (resolved === null || resolved.external || resolved.id.startsWith('\0')) continue;
				const file = fromRolldownModuleId(resolved.id).replace(/[?#].*$/u, '');
				addDependency(packages.of(importer), packages.of(file));
				if (LOADABLE_MODULE.test(file)) this.emitFile({ type: 'chunk', id: resolved.id });
			}
			return null;
		},
		load(id) {
			if (!id.startsWith(ROOT_PREFIX)) return null;
			const specifiers = byImporter.get(importers[Number(id.slice(ROOT_PREFIX.length))]!) ?? [];
			return specifiers.map((specifier) => `import ${JSON.stringify(specifier)};`).join('\n');
		},
	};
	await scan({
		input,
		platform: 'node',
		resolve: { conditionNames: [...conditionNames] },
		plugins: [plugin],
		logLevel: 'silent',
	});
}

/**
 * The one package each name the graph imports resolves to.
 *
 * @throws When a root import resolved to nothing, or one name to two versions, which the one top folder cannot serve.
 */
function selectRootPackages(
	rootPackages: ReadonlyMap<string, ReadonlyMap<string, InstalledPackage>>,
	unresolved: readonly StandaloneRoot[],
): Map<string, InstalledPackage> {
	const [missing] = unresolved;
	if (missing) {
		throw new Error(
			`The server imports ${missing.specifier} from ${missing.importer}, which does not resolve there, so a standalone build cannot copy it. Install it.`,
		);
	}
	const roots = new Map<string, InstalledPackage>();
	for (const [name, found] of rootPackages) {
		const [first, second] = [...found.values()].sort((left, right) => left.version.localeCompare(right.version));
		if (second) {
			throw new Error(
				`The server imports ${name} at two versions, ${first!.version} from ${first!.dir} and ${second.version} from ${second.dir}, and a standalone build serves one from dist/server/node_modules. Make the app resolve one version of ${name}.`,
			);
		}
		roots.set(name, first!);
	}
	return roots;
}

/**
 * Places each package so every importer resolves the version it was built with ({@link planStandalonePackages}).
 *
 * @remarks
 * `path` segments are package names: `['a', 'b']` is `node_modules/a/node_modules/b`. A package resolves a name as
 * Node does, from its own folder up to the top, so a name another version holds on the way is nested below the
 * importer instead.
 */
function place(
	roots: readonly InstalledPackage[],
	dependencies: ReadonlyMap<string, ReadonlySet<InstalledPackage>>,
): StandalonePlacement[] {
	const placed = new Map<string, InstalledPackage>();
	const queue: { pkg: InstalledPackage; at: string[] }[] = [];
	for (const pkg of roots) {
		if (placed.has(pathKey([pkg.name]))) continue;
		placed.set(pathKey([pkg.name]), pkg);
		queue.push({ pkg, at: [pkg.name] });
	}
	while (queue.length > 0) {
		const { pkg, at } = queue.shift()!;
		for (const dependency of dependencies.get(identity(pkg)) ?? []) {
			const target = targetOf(dependency, at, placed);
			if (target === undefined) continue;
			placed.set(pathKey(target), dependency);
			queue.push({ pkg: dependency, at: target });
		}
	}
	return [...placed].map(([key, pkg]) => ({ ...pkg, path: key.split('\0').join('/node_modules/') }));
}

function pathKey(names: readonly string[]): string {
	return names.join('\0');
}

/** Where `dependency` must go for a package at `at` to resolve it, or `undefined` when it already does. */
function targetOf(dependency: InstalledPackage, at: readonly string[], placed: ReadonlyMap<string, InstalledPackage>) {
	for (let depth = at.length; depth >= 0; depth--) {
		const found = placed.get(pathKey([...at.slice(0, depth), dependency.name]));
		if (found === undefined) continue;
		return identity(found) === identity(dependency) ? undefined : [...at, dependency.name];
	}
	return [dependency.name];
}

function identity(pkg: InstalledPackage): string {
	return `${pkg.name}@${pkg.version}`;
}

type PackageManifest = {
	name?: string;
	version?: string;
	dependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};

function readManifest(dir: string): PackageManifest {
	return JSON.parse(fileSystem.readFileSync(path.join(dir, 'package.json'))) as PackageManifest;
}

/** The package `name` as Node resolves it from `fromDir`: in the nearest `node_modules` folder above that holds it. */
function findInstalledPackage(name: string, fromDir: string, packages: PackageIndex): InstalledPackage | undefined {
	for (let dir = fromDir; ; dir = path.dirname(dir)) {
		const candidate = path.join(dir, 'node_modules', name, 'package.json');
		if (fileSystem.exists(candidate)) return packages.of(fileSystem.realpath(candidate));
		if (path.dirname(dir) === dir) return undefined;
	}
}

/** Finds the package a file belongs to, once per folder. */
class PackageIndex {
	private readonly byDir = new Map<string, InstalledPackage>();
	private readonly byIdentity = new Map<string, InstalledPackage>();

	/** @throws When `file` is in a Plug'n'Play archive or in no package. */
	of(file: string): InstalledPackage {
		if (file.includes('.zip/')) {
			throw new Error(
				`${file} is inside a Plug'n'Play archive, which a standalone build cannot copy. Install with a node_modules linker.`,
			);
		}
		const segments = file.split('/');
		const last = segments.lastIndexOf('node_modules');
		if (last >= 0 && last + 1 < segments.length) {
			const length = /^[@.]/u.test(segments[last + 1]!) ? 3 : 2;
			return this.at(segments.slice(0, last + length).join('/'), false);
		}
		for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
			const manifest = path.join(dir, 'package.json');
			if (fileSystem.exists(manifest) && typeof readManifest(dir).name === 'string') return this.at(dir, true);
			if (path.dirname(dir) === dir) {
				throw new Error(`${file} is in no package, so a standalone build cannot tell what to copy for it.`);
			}
		}
	}

	private at(dir: string, workspace: boolean): InstalledPackage {
		const known = this.byDir.get(dir);
		if (known) return known;
		const manifest = readManifest(dir);
		if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
			throw new Error(
				`${dir}/package.json names no package name and version, so a standalone build cannot copy it.`,
			);
		}
		const found: InstalledPackage = { name: manifest.name, version: manifest.version, dir, workspace };
		const pkg = this.byIdentity.get(identity(found)) ?? found;
		this.byIdentity.set(identity(pkg), pkg);
		this.byDir.set(dir, pkg);
		return pkg;
	}
}
