import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { ResolverFactory, type ResolverFactory as ResolverFactoryType } from 'oxc-resolver';
import { reachesDeniedFile } from '../utils/denied-files.ts';
import { toPackageRootSpecifier } from './package-specifier.ts';

const RESOLVABLE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mdx'] as const;

const resolverCache = new Map<string, ResolverFactoryType>();
const pathPrefixCache = new Map<string, string[]>();

function stripJsonComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/**
 * The tsconfig Bun resolves every module of this process with when it was launched with `--tsconfig-override`, relative
 * to the working directory as Bun reads it, or `undefined`.
 *
 * @remarks
 * Bun puts the flags of `BUN_OPTIONS` in `process.execArgv` too. Of several, the last is read.
 */
function bunTsconfigOverride(): string | undefined {
	if (!process.versions.bun) return undefined;
	const { execArgv } = process;
	let override: string | undefined;
	for (let index = 0; index < execArgv.length; index++) {
		const flag = execArgv[index]!;
		if (flag.startsWith('--tsconfig-override=')) override = flag.slice('--tsconfig-override='.length);
		else if (flag === '--tsconfig-override' && execArgv[index + 1] !== undefined) override = execArgv[++index];
	}
	return override === undefined ? undefined : path.resolve(path.cwd(), path.fromNative(override));
}

/**
 * The tsconfig of `projectRoot`: the one the runtime resolves its modules with ({@link bunTsconfigOverride}), else its
 * `tsconfig.json`.
 *
 * @remarks
 * Bun applies `--tsconfig-override` to every module it loads, whatever folder holds it, so the build resolves an alias
 * as the running app does, and the Bun entry view scan finds a view imported through an alias only the override
 * defines.
 */
function findTsconfigPath(projectRoot: string): string | undefined {
	const candidate = bunTsconfigOverride() ?? path.join(projectRoot, 'tsconfig.json');
	return fileSystem.exists(candidate) ? candidate : undefined;
}

function readJsonFile(filePath: string): unknown {
	const source = fileSystem.readFileSync(filePath);
	try {
		return JSON.parse(source);
	} catch {
		return JSON.parse(stripJsonComments(source));
	}
}

/**
 * Loads `compilerOptions.paths` keys from tsconfig, following `extends` recursively.
 */
export function loadTsconfigPathPrefixes(projectRoot: string): string[] {
	const cached = pathPrefixCache.get(projectRoot);
	if (cached) {
		return cached;
	}

	const tsconfigPath = findTsconfigPath(projectRoot);
	if (!tsconfigPath) {
		pathPrefixCache.set(projectRoot, []);
		return [];
	}

	const prefixes = new Set<string>();
	const visited = new Set<string>();

	const collectFromConfig = (configPath: string) => {
		const normalized = path.resolve(configPath);
		if (visited.has(normalized)) {
			return;
		}

		visited.add(normalized);

		let config: { extends?: string; compilerOptions?: { paths?: Record<string, string[]> } };
		try {
			config = readJsonFile(normalized) as typeof config;
		} catch {
			return;
		}

		if (typeof config.extends === 'string') {
			const parentPath = path.resolve(path.dirname(normalized), config.extends);
			collectFromConfig(parentPath);
		}

		for (const key of Object.keys(config.compilerOptions?.paths ?? {})) {
			if (key.endsWith('/*')) {
				prefixes.add(key.slice(0, -1));
				continue;
			}

			if (key.endsWith('*')) {
				prefixes.add(key.slice(0, -1));
				continue;
			}

			prefixes.add(key);
		}
	};

	collectFromConfig(tsconfigPath);
	const resolvedPrefixes = [...prefixes];
	pathPrefixCache.set(projectRoot, resolvedPrefixes);
	return resolvedPrefixes;
}

/**
 * Loads `compilerOptions.paths` from the tsconfig of `projectRoot`, following `extends`, with every target absolute.
 *
 * @remarks
 * As in TypeScript, `paths` set in a config replaces the one it extends, and a relative path is relative to the
 * config that sets it. `baseUrl` is not applied. Empty when the project has no readable tsconfig or sets no `paths`.
 */
export function loadTsconfigPaths(projectRoot: string): Record<string, string[]> {
	const tsconfigPath = findTsconfigPath(projectRoot);
	let loaded: Record<string, string[]> | undefined;
	const visited = new Set<string>();
	const collect = (configPath: string): void => {
		const normalized = path.resolve(configPath);
		if (visited.has(normalized)) return;
		visited.add(normalized);
		let config: {
			extends?: string;
			compilerOptions?: { paths?: Record<string, string[]> };
		};
		try {
			config = readJsonFile(normalized) as typeof config;
		} catch {
			return;
		}
		const base = path.dirname(normalized);
		const { paths } = config.compilerOptions ?? {};
		if (paths && !loaded) {
			loaded = Object.fromEntries(
				Object.entries(paths).map(([key, targets]) => [
					key,
					targets.map((target) => path.resolve(base, target)),
				]),
			);
		}
		if (typeof config.extends === 'string') {
			const parent = path.resolve(base, config.extends);
			collect(fileSystem.exists(parent) ? parent : `${parent}.json`);
		}
	};
	if (tsconfigPath) collect(tsconfigPath);
	return loaded ?? {};
}

export function matchesTsconfigPathPrefix(specifier: string, prefixes: readonly string[]): boolean {
	return prefixes.some((prefix) => {
		if (prefix.endsWith('/')) {
			return specifier.startsWith(prefix);
		}

		return specifier === prefix || specifier.startsWith(`${prefix}/`);
	});
}

/**
 * Returns true when `specifier` looks like a bare npm package import rather than
 * a relative path, absolute path, node built-in, tsconfig alias, or `#` import map.
 */
export function isBarePackageImportSpecifier(specifier: string, projectRoot?: string): boolean {
	if (specifier.startsWith('.') || path.isAbsolute(specifier) || specifier.startsWith('/')) {
		return false;
	}

	if (specifier.startsWith('node:') || specifier.startsWith('#') || specifier.includes(':')) {
		return false;
	}

	if (projectRoot && matchesTsconfigPathPrefix(specifier, loadTsconfigPathPrefixes(projectRoot))) {
		return false;
	}

	return true;
}

function getResolverFactory(projectRoot: string): ResolverFactoryType | undefined {
	const cached = resolverCache.get(projectRoot);
	if (cached) {
		return cached;
	}

	const tsconfigPath = findTsconfigPath(projectRoot);
	if (!tsconfigPath) {
		return undefined;
	}

	const resolver = new ResolverFactory({
		tsconfig: {
			configFile: tsconfigPath,
		},
		extensions: [...RESOLVABLE_EXTENSIONS],
		symlinks: false,
	});
	resolverCache.set(projectRoot, resolver);
	return resolver;
}

const BROWSER_FIRST_CONDITION_NAMES = ['browser', 'module', 'import', 'default'] as const;
/**
 * Omit `browser` so package `exports` cannot select a legacy UMD facade when both
 * `browser` and `import` conditions are published. Legacy `mainFields.browser`
 * remains available after `module` for packages without `exports`.
 */
const MODULE_FIRST_CONDITION_NAMES = ['module', 'import', 'default'] as const;
const BROWSER_FIRST_MAIN_FIELDS = ['browser', 'module', 'main'] as const;
const MODULE_FIRST_MAIN_FIELDS = ['module', 'browser', 'main'] as const;

/**
 * Package roots that ship an explicit browser facade and must keep browser-first
 * resolution during vendor prebundles.
 *
 * @remarks
 * Prefer expanding this set only for dual packages whose `"browser"` / `exports.browser`
 * entry is the intentional client facade (for example `@ecopages/core`).
 */
const BROWSER_FIRST_PACKAGE_ROOTS = new Set<string>(['@ecopages/core']);

const browserPackageResolvers = new Map<string, ResolverFactoryType>();

function usesBrowserFirstPackageResolution(specifier: string): boolean {
	const packageRoot = toPackageRootSpecifier(specifier);
	return BROWSER_FIRST_PACKAGE_ROOTS.has(packageRoot);
}

function getBrowserPackageResolver(
	projectRoot: string,
	mainFields: readonly string[],
	conditionNames: readonly string[],
): ResolverFactoryType {
	const normalizedRoot = path.resolve(projectRoot);
	const cacheKey = `${normalizedRoot}\0${mainFields.join(',')}\0${conditionNames.join(',')}`;
	const cached = browserPackageResolvers.get(cacheKey);
	if (cached) {
		return cached;
	}

	const resolver = new ResolverFactory({
		conditionNames: [...conditionNames],
		mainFields: [...mainFields],
		extensions: [...RESOLVABLE_EXTENSIONS],
		symlinks: false,
	});
	browserPackageResolvers.set(cacheKey, resolver);
	return resolver;
}

/**
 * Clears what the project module resolvers remember about the filesystem.
 *
 * @remarks
 * oxc-resolver caches each lookup, a failed one included, so a file created or deleted after a lookup would keep its
 * old answer. The dev server clears the caches on every file change.
 */
export function clearProjectModuleResolverCaches(): void {
	for (const resolver of resolverCache.values()) resolver.clearCache();
	subpathImportResolver.clearCache();
}

/**
 * Drops what the bare package resolvers cached about the filesystem.
 *
 * @remarks
 * The resolvers cache directory lookups and symlink targets, so after a package install a specifier would keep
 * resolving to the file it reached before.
 */
export function clearBarePackageResolverCaches(): void {
	for (const resolver of browserPackageResolvers.values()) resolver.clearCache();
}

/** The file an import in a package graph leads to, by {@link findBrowserPackageFile}. */
type BrowserPackageFile = {
	path: string;
	packageJsonPath?: string;
	/** Whether a name on the way to the file, or its real path, is one the dev server refuses ({@link reachesDeniedFile}). */
	denied: boolean;
};

/** Resolves `specifier`, bare or relative, as {@link resolveBarePackageBrowserEntry} does, and says whether it is denied. */
function findBrowserPackageFile(
	projectRoot: string,
	specifier: string,
	fromDirectory: string,
): BrowserPackageFile | undefined {
	const browserFirst = usesBrowserFirstPackageResolution(specifier);
	const mainFields = browserFirst ? BROWSER_FIRST_MAIN_FIELDS : MODULE_FIRST_MAIN_FIELDS;
	const conditionNames = browserFirst ? BROWSER_FIRST_CONDITION_NAMES : MODULE_FIRST_CONDITION_NAMES;
	const result = getBrowserPackageResolver(projectRoot, mainFields, conditionNames).sync(fromDirectory, specifier);
	if (result.error || !result.path) return undefined;
	const found = path.fromNative(result.path);
	const real = realpathIfPresent(found);
	return {
		path: real,
		packageJsonPath: result.packageJsonPath && realpathIfPresent(path.fromNative(result.packageJsonPath)),
		denied: reachesDeniedFile(found, real),
	};
}

/** The real path of `file`, or `file` when it was deleted since. */
function realpathIfPresent(file: string): string {
	try {
		return fileSystem.realpath(file);
	} catch {
		return file;
	}
}

/**
 * Whether `specifier`, bare or relative, leads from `fromDirectory` to a file the dev server refuses, which no bundle
 * of packages may hold.
 */
export function leadsToDeniedPackageFile(projectRoot: string, specifier: string, fromDirectory: string): boolean {
	return findBrowserPackageFile(projectRoot, specifier, fromDirectory)?.denied ?? false;
}

/**
 * Resolves a bare npm package entry for browser vendor prebundles.
 *
 * @param fromDirectory - Where resolution starts: the importing module's directory, since strict installs do
 * not expose a package's own dependencies at the root. Defaults to `projectRoot`.
 * @returns The entry `path` and the installed package's root `package.json`
 * (`packageJsonPath`), which stays the root manifest when the entry sits below a
 * nested one such as `cjs/package.json`. `undefined` when nothing resolves, or the entry is a denied file.
 *
 * @remarks
 * Framework-owned dual packages such as `@ecopages/core` keep browser-first
 * `mainFields` and `conditionNames` so vendor prebundles pick the browser facade.
 * Third-party packages prefer ESM (`module` / `import`) and omit the `browser`
 * export condition so legacy UMD `exports.browser` entries cannot win during
 * Rolldown bundling.
 */
export function resolveBarePackageBrowserEntry(
	projectRoot: string,
	specifier: string,
	fromDirectory: string = projectRoot,
): { path: string; packageJsonPath?: string } | undefined {
	const file = findBrowserPackageFile(projectRoot, specifier, fromDirectory);
	return file === undefined || file.denied ? undefined : { path: file.path, packageJsonPath: file.packageJsonPath };
}

/**
 * Follows a barrel that only re-exports one module to that module.
 *
 * @returns The target, and the barrel when it was read to find it: a change to the barrel changes the answer.
 */
function resolveAliasedBarrelTarget(resolvedPath: string): { path: string; barrel?: string } {
	const collapsed = collapseBarrel(resolvedPath);
	return collapsed === resolvedPath ? { path: resolvedPath } : { path: collapsed, barrel: resolvedPath };
}

function collapseBarrel(resolvedPath: string): string {
	if (!path.basename(resolvedPath).startsWith('index.')) {
		return resolvedPath;
	}

	const source = fileSystem.readFileSync(resolvedPath).trim();
	const match = source.match(/^export\s+\*\s+from\s+['"]([^'"]+)['"]\s*;?$/);

	if (!match?.[1]?.startsWith('.')) {
		return resolvedPath;
	}

	const targetDir = path.dirname(resolvedPath);
	const targetBase = path.resolve(targetDir, match[1]);

	for (const extension of RESOLVABLE_EXTENSIONS) {
		const candidate = `${targetBase}${extension}`;
		if (fileSystem.exists(candidate)) {
			return candidate;
		}
	}

	for (const extension of RESOLVABLE_EXTENSIONS) {
		const candidate = path.join(targetBase, `index${extension}`);
		if (fileSystem.exists(candidate)) {
			return candidate;
		}
	}

	return resolvedPath;
}

/**
 * Resolves a relative import against the filesystem without requiring tsconfig.
 *
 * @remarks
 * Used when oxc-resolver has no tsconfig (minimal fixtures / apps without paths)
 * and as a fallback when the resolver cannot locate a relative specifier.
 */
export function resolveRelativeModulePath(fromFile: string, specifier: string): string | undefined {
	if (!specifier.startsWith('.')) {
		return undefined;
	}

	return relativeModuleCandidates(fromFile, specifier).find((candidate) => fileSystem.exists(candidate));
}

/**
 * The files a relative import resolves to, in the order {@link resolveRelativeModulePath} tries them: the path as
 * written, then with each resolvable extension, then as a directory's `index` file.
 */
export function relativeModuleCandidates(fromFile: string, specifier: string): string[] {
	return moduleFileCandidates(path.resolve(path.dirname(fromFile), specifier));
}

function moduleFileCandidates(targetBase: string): string[] {
	return [
		targetBase,
		...RESOLVABLE_EXTENSIONS.map((extension) => `${targetBase}${extension}`),
		...RESOLVABLE_EXTENSIONS.map((extension) => path.join(targetBase, `index${extension}`)),
	];
}

/**
 * The files a project import resolves to once one exists: a relative or absolute path, a tsconfig `paths` alias or a
 * package `imports` (`#`) specifier, each expanded as {@link relativeModuleCandidates} expands a relative one.
 *
 * @remarks
 * The dev server records them for an import that resolves to no file, so creating the module compiles the importer
 * again. A bare package specifier has none: the vendor graph resolves it.
 */
export function projectModuleCandidates(projectRoot: string, fromFile: string, moduleSpecifier: string): string[] {
	const specifier = stripSpecifierQuery(moduleSpecifier);
	if (specifier.startsWith('.') || path.isAbsolute(specifier)) return relativeModuleCandidates(fromFile, specifier);
	const targets = specifier.startsWith('#')
		? subpathImportTargets(fromFile, specifier)
		: aliasTargets(loadTsconfigPaths(projectRoot), specifier);
	return targets.flatMap(moduleFileCandidates);
}

/** The targets of a `paths` (or `imports`) map whose key matches `specifier`, with `*` replaced by the matched text. */
function aliasTargets(map: Readonly<Record<string, readonly string[]>>, specifier: string): string[] {
	return Object.entries(map).flatMap(([key, targets]) => {
		const star = key.indexOf('*');
		if (star === -1) return key === specifier ? [...targets] : [];
		const [prefix, suffix] = [key.slice(0, star), key.slice(star + 1)];
		if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) return [];
		const matched = specifier.slice(prefix.length, specifier.length - suffix.length);
		return targets.map((target) => target.replace('*', matched));
	});
}

/** The files the nearest `package.json` `imports` field maps a `#` specifier to, every condition included. */
function subpathImportTargets(fromFile: string, specifier: string): string[] {
	for (let directory = path.dirname(path.resolve(fromFile)); ; directory = path.dirname(directory)) {
		const manifest = path.join(directory, 'package.json');
		const imports = fileSystem.exists(manifest)
			? (readJsonFile(manifest) as { imports?: Record<string, unknown> }).imports
			: undefined;
		if (imports) {
			const map = Object.fromEntries(Object.entries(imports).map(([key, value]) => [key, collectStrings(value)]));
			return aliasTargets(map, specifier).map((target) => path.resolve(directory, target));
		}
		if (path.dirname(directory) === directory) return [];
	}
}

function collectStrings(value: unknown): string[] {
	if (typeof value === 'string') return [value];
	if (Array.isArray(value)) return value.flatMap(collectStrings);
	if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(collectStrings);
	return [];
}

/** A specifier without its query and hash, keeping the `#` that starts a package `imports` specifier. */
function stripSpecifierQuery(specifier: string): string {
	return specifier.replace(/(?!^)[?#].*$/u, '');
}

const subpathImportResolver = new ResolverFactory({
	conditionNames: ['browser', 'module', 'import', 'default'],
	extensions: [...RESOLVABLE_EXTENSIONS],
	symlinks: false,
});

/**
 * The path that names the module file a resolver found at `found`: its real path, or `found` as written when a link on
 * the way makes it a denied file ({@link reachesDeniedFile}).
 *
 * @remarks
 * The real path of a `.env.json` that links to `env/production.json` no longer says that the file is denied, so no
 * later check could tell. A module resolver therefore keeps links (`symlinks: false`) and follows them here.
 */
function moduleFilePath(found: string): string {
	const real = fileSystem.realpath(found);
	return real !== found && reachesDeniedFile(found, real) ? found : real;
}

/** The file `specifier` leads to from `fromFile`, by {@link moduleFilePath}, or `undefined` when it leads to none. */
function resolveModuleFile(resolver: ResolverFactoryType, fromFile: string, specifier: string): string | undefined {
	const { path: found } = resolver.sync(path.dirname(fromFile), specifier);
	return found ? moduleFilePath(path.fromNative(found)) : undefined;
}

/**
 * Resolves a relative, tsconfig path alias or package `imports` (`#`) import (via oxc-resolver).
 *
 * @remarks
 * A query or hash on the specifier, such as a module variant, is not part of the file and is dropped; the `#` that
 * starts a package `imports` specifier is kept.
 * oxc-resolver returns native paths, so a result is converted to forward slashes like every other path core
 * compares. A file the resolver found is named by its real path, except one a link makes a denied file, which keeps the
 * name that says so: whoever checks the path refuses it ({@link moduleFilePath}).
 * A `#` import can lead to a package, which is searched from the importer's real folder, as Node searches it: a package
 * manager installs what a linked package depends on beside the package, not beside the link.
 *
 * @param options.preserveBarrel - Returns an aliased `index.*` barrel itself, and a relative import by its real path.
 * @param options.followBarrel - `false` returns an aliased barrel itself without reading it, and a relative import by
 * the path it names: resolution by path only, for a caller that must authorize a file before it reads it.
 */
export function resolveProjectModulePath(
	projectRoot: string,
	fromFile: string,
	moduleSpecifier: string,
	options?: { preserveBarrel?: boolean; followBarrel?: boolean },
): string | undefined {
	return resolveProjectModule(projectRoot, fromFile, moduleSpecifier, options).path;
}

/**
 * The result of {@link resolveProjectModule}: the file, and every file the resolution read.
 *
 * @remarks
 * A caller that must know when the answer changes watches `read` as well as `path`, together with the candidates
 * from {@link projectModuleCandidates} that were absent.
 */
export type ProjectModuleResolution = { path: string | undefined; read: readonly string[] };

/** The resolution of a file the resolver found: an aliased barrel is collapsed to its target unless `options` keep it. */
function collapseAliasedBarrel(
	resolved: string,
	options?: { preserveBarrel?: boolean; followBarrel?: boolean },
): ProjectModuleResolution {
	if (options?.preserveBarrel || options?.followBarrel === false) return { path: resolved, read: [] };
	const target = resolveAliasedBarrelTarget(resolved);
	return { path: target.path, read: target.barrel === undefined ? [] : [target.barrel] };
}

/** {@link resolveProjectModulePath}, with the barrel file it read to collapse an aliased barrel to its target. */
export function resolveProjectModule(
	projectRoot: string,
	fromFile: string,
	moduleSpecifier: string,
	options?: { preserveBarrel?: boolean; followBarrel?: boolean },
): ProjectModuleResolution {
	const specifier = stripSpecifierQuery(moduleSpecifier);
	if (specifier.startsWith('#')) {
		const importer = path.join(realpathIfPresent(path.dirname(fromFile)), path.basename(fromFile));
		return { path: resolveModuleFile(subpathImportResolver, importer, specifier), read: [] };
	}
	const prefixes = loadTsconfigPathPrefixes(projectRoot);
	const isRelative = specifier.startsWith('.');
	const isPathAlias = matchesTsconfigPathPrefix(specifier, prefixes);

	if (!isRelative && !isPathAlias) {
		return { path: undefined, read: [] };
	}

	const resolver = getResolverFactory(projectRoot);
	if (resolver) {
		const file = resolveModuleFile(resolver, fromFile, specifier);
		if (file !== undefined) return collapseAliasedBarrel(file, options);
	}

	if (isRelative) {
		const relativePath = resolveRelativeModulePath(fromFile, specifier);
		return {
			path: relativePath && options?.preserveBarrel ? moduleFilePath(relativePath) : relativePath,
			read: [],
		};
	}

	return { path: undefined, read: [] };
}

/**
 * Resolves a TS path alias import using the app's tsconfig `paths` (via oxc-resolver) to a real path, by which a build
 * names every module.
 */
export function resolveProjectImportPath(projectRoot: string, fromFile: string, specifier: string): string | undefined {
	if (!matchesTsconfigPathPrefix(specifier, loadTsconfigPathPrefixes(projectRoot))) {
		return undefined;
	}

	const file = resolveProjectModulePath(projectRoot, fromFile, specifier);
	return file === undefined ? undefined : fileSystem.realpath(file);
}

const packageStylesheetResolvers = new Map<string, ResolverFactoryType>();

function getPackageStylesheetResolver(conditionNames: readonly string[]): ResolverFactoryType {
	const key = conditionNames.join(',');
	let resolver = packageStylesheetResolvers.get(key);
	if (!resolver) {
		resolver = new ResolverFactory({ conditionNames: [...conditionNames], extensions: [] });
		packageStylesheetResolvers.set(key, resolver);
	}
	return resolver;
}

/**
 * Resolves a bare package specifier imported for its side effects to the stylesheet it names.
 *
 * @returns The real path of the stylesheet, or `undefined` when the specifier does not name one.
 *
 * @remarks
 * A specifier ending in `.css` (`pkg/style.css`) resolves through the package's `exports` with the `style`
 * condition first, then `browser`, `import` and `default`, and throws when the package does not provide it. Any
 * other specifier (`swiper/css`, `@fontsource/inter`) resolves as a browser script import would, without the
 * `style` condition, and names a stylesheet only when that resolves to a `.css` file, so a package whose entry is
 * a script is never read as its stylesheet.
 */
export function resolvePackageStylesheetPath(fromFile: string, specifier: string): string | undefined {
	const named = specifier.endsWith('.css');
	const conditionNames = named ? ['style', 'browser', 'import', 'default'] : ['browser', 'import', 'default'];
	const result = getPackageStylesheetResolver(conditionNames).sync(path.dirname(fromFile), specifier);
	if (!result.path) {
		if (named) {
			throw new Error(
				`[ecopages] Cannot resolve package stylesheet ${JSON.stringify(specifier)} from ${fromFile}${result.error ? `: ${result.error}` : ''}`,
			);
		}
		return undefined;
	}
	return result.path.endsWith('.css') ? fileSystem.realpath(result.path) : undefined;
}

const packageModuleResolver = new ResolverFactory({
	conditionNames: ['browser', 'import', 'default'],
	extensions: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'],
	symlinks: false,
});

/**
 * Resolves a bare package specifier, or a relative one inside a package, to the script it names.
 *
 * @returns Its path by {@link moduleFilePath}, or `undefined` when nothing resolves.
 *
 * @remarks
 * Resolves as a browser script import would, so discovery reads the same module a browser bundle holds.
 */
export function resolvePackageModulePath(fromFile: string, specifier: string): string | undefined {
	return resolveModuleFile(packageModuleResolver, fromFile, specifier);
}
