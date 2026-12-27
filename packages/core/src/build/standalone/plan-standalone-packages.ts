import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { Plugin as RolldownPlugin } from 'rolldown';
import { toPackageRootSpecifier } from '../../plugins/package-specifier.ts';
import { isNodeBuiltinSpecifier } from '../../utils/node-builtin.ts';
import { fromRolldownModuleId, toRolldownModuleId } from '../rolldown/rolldown-module-id.ts';

/** An import the server graph leaves for the runtime, and where it resolves from. */
export type StandaloneRoot = {
	/** What the import names: a package by its bare name, or an installed file by its absolute path. */
	specifier: string;
	/** The file the import resolves from: the importing module, core for a dependency of core, or a file in the app root. */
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
	/** The package each name the graph imports resolves to. */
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
export const RESOLVE_CALL = /\b(?:import\.meta|require)\.resolve\(\s*(['"])([^'"\n]+)\1/gu;
/**
 * A load by a computed name: a `createRequire`, `module.require` or `__non_webpack_require__`; an `import()`,
 * `require()`, `require.resolve()` or `import.meta.resolve()` of anything but a string literal; or `require` read as a
 * value, as in `const load = require` or `f(require)`.
 *
 * @remarks
 * A resolve counts because the path it returns is then loaded, read or spawned. `require` is a value unless it is called,
 * a property of it is read, it follows `typeof`, a `.` or a quote, or it is an object key. Comments and strings are not
 * skipped, so a `require` that prose follows on its line, or that a `-` follows, as in an eslint rule name, is not read
 * as a value; any other match in them counts, which is safe, since matching too much only copies a package's optional
 * dependencies and required peers.
 */
const COMPUTED_LOAD =
	/\b(?:createRequire|__non_webpack_require__)\b|\bmodule\.require\b|(?<![\w$.'"`]|\btypeof\s+)require(?![\w$:-]|\s*[(.]|[ \t]+[\w$])|\b(?:import|require|(?:import\.meta|require)\.resolve)\s*\(\s*(?!(['"])[^'"\n]*\1\s*[,)])/u;

/**
 * Chooses the packages a standalone build copies into the server graph's `node_modules`, and where each goes.
 *
 * @remarks
 * Whole packages, chosen by walking the import graph from the graph's package imports: each condition set runs one
 * Rolldown scan with nothing external but built-ins, so every literal `import`, `import()` and `require()` of every
 * reached module counts, in TypeScript packages too. So does the module a literal `import.meta.resolve()` or
 * `require.resolve()` names, which a package imports by the URL it resolves, with what it imports in turn. Each reached
 * package whose code loads by a computed name ({@link COMPUTED_LOAD}: a `createRequire`, an aliased `require`, or an
 * `import()`, `require()` or resolve of anything but a string literal) then brings the installed packages it may load that way
 * ({@link loadedByComputedName}) and does not import literally, with their manifest dependencies, and each package of
 * `include` brings its manifest dependencies, the graph's own imports included. A package the scan reached none of the
 * code of, such as a manifest dependency, is assumed to load by a computed name. So a peer a package only declares,
 * such as a `typescript` peer for its types, or one it imports literally, whose reached modules the scan already
 * walked, adds nothing. A package is identified by name and version, so two folders of one version, such as two pnpm peer
 * variants, are one package. It is placed under the name its importer loads it by, so an npm alias such as
 * `"string-width-cjs": "npm:string-width@^4"` keeps its alias.
 *
 * The layout is npm's hoisted one: the first version of a name reached goes to the top, and another version of it
 * goes below the `node_modules` of the package that imports it, so each package resolves the version it was built
 * with. A package the graph names only by the path of a file is not looked up by its name, so it is placed last: where
 * its version already is, at the top when its name is free there, and at `name@version` otherwise.
 *
 * @throws When two versions of one name are both imported by the graph itself, by that name, which only the top folder serves;
 * when a root import resolves to nothing; or when a reached file lies in no package or in a Plug'n'Play archive.
 */
export async function planStandalonePackages(options: PlanStandalonePackagesOptions): Promise<StandalonePlan> {
	const packages = new PackageIndex();
	const dependencies = new Map<string, Map<string, Dependency>>();
	const addDependency = (from: InstalledPackage, name: string, to: InstalledPackage) => {
		if (identity(from) === identity(to)) return;
		let edges = dependencies.get(identity(from));
		if (!edges) dependencies.set(identity(from), (edges = new Map()));
		edges.set(`${name}\0${identity(to)}`, { name, pkg: to });
	};
	const rootPackages = new Map<string, Map<string, InstalledPackage>>();
	const namedByPath = new Map<string, InstalledPackage>();
	const unresolved: StandaloneRoot[] = [];
	const loadsByComputedName = new Map<string, boolean>();
	if (options.roots.length > 0) {
		for (const conditionNames of options.conditionSets) {
			await scanRoots(
				options.roots,
				path.join(options.rootDir, 'package.json'),
				conditionNames,
				packages,
				{ rootPackages, namedByPath, unresolved, loadsByComputedName },
				addDependency,
			);
		}
	}
	const roots = selectRootPackages(rootPackages, unresolved);

	/** Whether each package reached so far was walked with its manifest dependencies, by identity. */
	const reached = new Map<string, boolean>();
	const reach = (pkg: InstalledPackage, manifestClosure: boolean) => {
		const walked = reached.get(identity(pkg));
		if (walked === true || walked === manifestClosure) return;
		reached.set(identity(pkg), manifestClosure);
		const manifest = readManifest(pkg.dir);
		const imported = new Set([...(dependencies.get(identity(pkg))?.values() ?? [])].map(({ name }) => name));
		const computed =
			loadsByComputedName.get(identity(pkg)) === false
				? []
				: loadedByComputedName(manifest).filter((name) => !imported.has(name));
		for (const name of computed) {
			const installed = findInstalledPackage(name, pkg.dir, packages);
			if (installed) {
				addDependency(pkg, name, installed);
				reach(installed, true);
			}
		}
		if (manifestClosure) {
			for (const name of Object.keys(manifest.dependencies ?? {})) {
				const dependency = findInstalledPackage(name, pkg.dir, packages);
				if (!dependency) {
					throw new Error(`${pkg.name}@${pkg.version} depends on ${name}, which is not installed beside it.`);
				}
				addDependency(pkg, name, dependency);
				reach(dependency, true);
			}
		}
		for (const { pkg: dependency } of dependencies.get(identity(pkg))?.values() ?? []) {
			reach(dependency, manifestClosure);
		}
	};
	for (const pkg of [...roots.values(), ...namedByPath.values()]) reach(pkg, false);
	const included = new Map<string, InstalledPackage>();
	for (const name of options.include) {
		const pkg = findInstalledPackage(name, options.rootDir, packages);
		if (!pkg) {
			throw new Error(
				`build.standalone.include names ${name}, which is not installed in ${options.rootDir}/node_modules.`,
			);
		}
		included.set(name, pkg);
		reach(pkg, true);
	}

	return { placements: place([...roots, ...included], [...namedByPath.values()], dependencies), roots };
}

/** A package one package loads, by the name it loads it by. */
type Dependency = {
	/** The name the importer writes: the package's own, or the alias an npm alias installs it under. */
	name: string;
	pkg: InstalledPackage;
};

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

/**
 * Scans from the roots under `conditionNames`, recording each root's package and each package-to-package import.
 *
 * @remarks
 * A root its importer cannot resolve is looked up from the app at `appImporter`, where the emitted graph runs. The build
 * adds such an import to a module of a package that does not depend on what it names.
 */
async function scanRoots(
	roots: readonly StandaloneRoot[],
	appImporter: string,
	conditionNames: readonly string[],
	packages: PackageIndex,
	found: {
		rootPackages: Map<string, Map<string, InstalledPackage>>;
		/** The packages of the files the graph names by their path, by identity. */
		namedByPath: Map<string, InstalledPackage>;
		unresolved: StandaloneRoot[];
		/** Whether any module of a package the scan reached loads by a computed name, by identity. */
		loadsByComputedName: Map<string, boolean>;
	},
	addDependency: (from: InstalledPackage, name: string, to: InstalledPackage) => void,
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
		if (path.isAbsolute(specifier)) {
			found.namedByPath.set(identity(pkg), pkg);
			return;
		}
		const name = installName(specifier, pkg);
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
				const options = { ...extraOptions, skipSelf: true };
				const resolved =
					(await this.resolve(source, from, options)) ??
					(rootIndex >= 0 ? await this.resolve(source, toRolldownModuleId(appImporter), options) : null);
				if (resolved === null || resolved.external || resolved.id.startsWith('\0')) {
					if (rootIndex >= 0) found.unresolved.push({ specifier: source, importer: importers[rootIndex]! });
					return { id: source, external: true };
				}
				const file = fromRolldownModuleId(resolved.id).replace(/[?#].*$/u, '');
				if (rootIndex >= 0) rootOf(source, file);
				else if (importer) {
					const pkg = packages.of(file);
					addDependency(packages.of(fromRolldownModuleId(importer)), installName(source, pkg), pkg);
				}
				return LOADABLE_MODULE.test(file) ? resolved : { id: resolved.id, external: true };
			},
		},
		async transform(code, id) {
			const importer = fromRolldownModuleId(id);
			if (path.isAbsolute(importer)) {
				const owner = identity(packages.of(importer));
				found.loadsByComputedName.set(
					owner,
					found.loadsByComputedName.get(owner) === true || COMPUTED_LOAD.test(code),
				);
			}
			for (const [, , specifier] of code.matchAll(RESOLVE_CALL)) {
				if (specifier!.startsWith('.') || isNodeBuiltinSpecifier(specifier!)) continue;
				const resolved = await this.resolve(specifier!, id, { skipSelf: true });
				if (resolved === null || resolved.external || resolved.id.startsWith('\0')) continue;
				const file = fromRolldownModuleId(resolved.id).replace(/[?#].*$/u, '');
				const pkg = packages.of(file);
				addDependency(packages.of(importer), installName(specifier!, pkg), pkg);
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
 * The name an import of `specifier` loads `pkg` by: the package name a bare specifier writes, which differs from the
 * manifest's for an npm alias, or the manifest's for any other specifier.
 */
function installName(specifier: string, pkg: InstalledPackage): string {
	return /^[^./\\#]/u.test(specifier) && !specifier.includes(':') ? toPackageRootSpecifier(specifier) : pkg.name;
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
 * `path` segments are the names importers load packages by, an npm alias's own included: `['a', 'b']` is
 * `node_modules/a/node_modules/b`. A package resolves a name as Node does, from its own folder up to the top, so a
 * name another version holds on the way is nested below the importer instead.
 */
function place(
	roots: readonly (readonly [string, InstalledPackage])[],
	namedByPath: readonly InstalledPackage[],
	dependencies: ReadonlyMap<string, ReadonlyMap<string, Dependency>>,
): StandalonePlacement[] {
	const placed = new Map<string, InstalledPackage>();
	const queue: { pkg: InstalledPackage; at: string[] }[] = [];
	const put = (pkg: InstalledPackage, at: string[]) => {
		placed.set(pathKey(at), pkg);
		queue.push({ pkg, at });
	};
	const placeDependencies = () => {
		while (queue.length > 0) {
			const { pkg, at } = queue.shift()!;
			for (const dependency of dependencies.get(identity(pkg))?.values() ?? []) {
				const target = targetOf(dependency, at, placed);
				if (target !== undefined) put(dependency.pkg, target);
			}
		}
	};
	for (const [name, pkg] of roots) {
		if (!placed.has(pathKey([name]))) put(pkg, [name]);
	}
	placeDependencies();
	for (const pkg of namedByPath) {
		if ([...placed.values()].some((other) => identity(other) === identity(pkg))) continue;
		put(pkg, [placed.has(pathKey([pkg.name])) ? identity(pkg) : pkg.name]);
		placeDependencies();
	}
	return [...placed].map(([key, pkg]) => ({ ...pkg, path: key.split('\0').join('/node_modules/') }));
}

function pathKey(names: readonly string[]): string {
	return names.join('\0');
}

/** Where `dependency` must go for a package at `at` to resolve it, or `undefined` when it already does. */
function targetOf({ name, pkg }: Dependency, at: readonly string[], placed: ReadonlyMap<string, InstalledPackage>) {
	for (let depth = at.length; depth >= 0; depth--) {
		const found = placed.get(pathKey([...at.slice(0, depth), name]));
		if (found === undefined) continue;
		return identity(found) === identity(pkg) ? undefined : [...at, name];
	}
	return [name];
}

function identity(pkg: InstalledPackage): string {
	return `${pkg.name}@${pkg.version}`;
}

/** Where a standalone build puts the installed file `file`, which the graph imports by its path, below the graph's folder. */
export function standalonePathOf(file: string, placements: readonly StandalonePlacement[]): string {
	const pkg = new PackageIndex().of(file);
	const placement = placements.find((candidate) => identity(candidate) === identity(pkg))!;
	return `./node_modules/${placement.path}/${path.relative(pkg.dir, file)}`;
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
			const known = this.byDir.get(dir);
			if (known) return known;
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
