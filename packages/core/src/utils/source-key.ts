import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { assertBrowserScriptAllowed } from './denied-browser-files.ts';
import { findPackageRoot, readPackageIdentity } from './package-path.ts';
import { isPathInside } from './path-containment.ts';
import { isScriptPackageSpecifier, type ScriptSpecifierResolver } from './script-specifier.ts';

/** The prefix of the key of a source file outside the app root, which names the file by its package. */
const PACKAGE_KEY_PREFIX = 'package:';

/** What {@link describeSourceFile} finds for a file: its key, and for a package file the package it is in. */
type SourceFile = { key: string; packageId?: string; packageName?: string; packageDir?: string };

/**
 * The start of a recorded declaration that was an absolute path in the root ({@link SourceKeys.declared}), before its
 * path relative to the root. It is no path, so it never names a declaration relative to its folder or one outside the
 * root.
 */
const ROOT_SPELLING = '<root>/';

/**
 * The start of a recorded declaration that was a package specifier ({@link SourceKeys.declaredScript}). It keeps the
 * specifier apart from a relative path of the same spelling declared from the same folder.
 */
const SPECIFIER_SPELLING = 'specifier:';

/** What a build records for {@link SourceKeys.seal}: the keys a sealed start cannot get by key arithmetic. */
export type RecordedSourceKeys = {
	/** See {@link SourceKeys.declaredKeys}. */
	declared: Readonly<Record<string, Readonly<Record<string, string>>>>;
	/** See {@link SourceKeys.pathKeys}. */
	paths: Readonly<Record<string, string>>;
	/**
	 * The keys the build recorded on its route and template records, by path relative to the root, which may climb out
	 * of it, as for a source folder beside the root.
	 */
	files?: Readonly<Record<string, string>>;
	/**
	 * The source key of each file a standalone build compiled into its `node_modules`, by the key of the file it wrote,
	 * so a sealed start keys a compiled workspace module as the build keyed its TypeScript source.
	 */
	compiled?: Readonly<Record<string, string>>;
	/** See {@link SourceKeys.linkedPackages}. */
	linkedPackages?: readonly string[];
};

/**
 * The key a build records for the source file `filePath`, and the key a later process looks the file up by.
 *
 * @remarks
 * A file is keyed by its real path, so it has one key whichever path reaches it. A file inside the real path of
 * `rootDir`, and not under a `node_modules` folder there, is keyed by its path relative to the root. Any other file,
 * such as a workspace package the app links or a package a deploy copied into `node_modules`, is keyed
 * `package:<name>@<version>/<path inside the package>`, from the nearest `package.json` with a name. Neither depends
 * on where the app sits, so a build moved to another folder, at another depth, still finds every file it recorded.
 * A file outside the root and outside any package with a name has no such identity, so keying it fails, in
 * `ecopages build` and `ecopages dev` alike.
 *
 * This only names a file. A key the app resolves back to a file later is made by its {@link SourceKeys}, which
 * records the package folder.
 *
 * @throws When `filePath` is outside `rootDir` and outside any package whose `package.json` has a name.
 */
export function toSourceKey(rootDir: string, filePath: string): string {
	const file = findSourceKey(rootDir, filePath);
	if (file !== undefined) return file;
	throw outsideError(rootDir, path.resolve(rootDir, filePath));
}

/**
 * The {@link toSourceKey} key of `filePath`, or `undefined` for a file that has none, which no build recorded: the
 * form for a lookup, where such a file is simply not found.
 */
export function findSourceKey(rootDir: string, filePath: string): string | undefined {
	return describeSourceFile(toRealPath(path.resolve(rootDir)), path.resolve(rootDir, filePath))?.key;
}

/** The source key of the file `packagePath` names (`<name>@<version>/<path inside the package>`). */
export function packageSourceKey(packagePath: string): string {
	return `${PACKAGE_KEY_PREFIX}${packagePath}`;
}

/** Whether `key` names a file outside the app root by its package. */
export function isPackageSourceKey(key: string): boolean {
	return key.startsWith(PACKAGE_KEY_PREFIX);
}

/** The key of the folder that holds the file `key` names: `''` for the app root, `package:<id>` for a package root. */
export function sourceKeyDir(key: string): string {
	const { prefix, segments } = splitKey(key);
	return joinKey(prefix, segments.slice(0, -1));
}

/**
 * The key of `relativePath` from the folder `dirKey` names, or `undefined` when the path climbs out of the app root
 * or out of the package, or reaches a `node_modules` folder, where no key names the file without reading the disk.
 *
 * @remarks
 * A file under `node_modules` is keyed by its package, never by a path through that folder, so a join there would
 * give the file a second key.
 */
export function joinSourceKey(dirKey: string, relativePath: string): string | undefined {
	const { prefix, segments } = splitKey(dirKey);
	const joined = [...segments];
	for (const segment of relativePath.split(/[\\/]/)) {
		if (segment === '' || segment === '.') continue;
		if (segment === 'node_modules') return undefined;
		if (segment !== '..') {
			joined.push(segment);
			continue;
		}
		if (joined.length === 0) return undefined;
		joined.pop();
	}
	return joinKey(prefix, joined);
}

/**
 * Keys the source files of one app and resolves the keys it made back to their files.
 *
 * @remarks
 * The app runtime owns one. Keying a package file records the real folder of `<name>@<version>`, and only a recorded
 * package resolves: a key is never resolved by searching for a package by name, so it cannot land on another
 * version, on a copy a deploy left elsewhere, or on a path where no file is. A process resolves a key only to read
 * the file, in `ecopages dev` and `ecopages build`, which key every file they compile; `ecopages start` reads no
 * source and carries keys as they are. Once sealed ({@link SourceKeys.seal}), a project path keys from the build's
 * record and reads no file, while a package path keeps its package key.
 */
export class SourceKeys {
	readonly rootDir: string;
	private realRootDir: string | undefined;
	private readonly packages = new Map<string, string>();
	private readonly declaredByDir = new Map<string, Map<string, string>>();
	private readonly keysByPath = new Map<string, string>();
	private sealed: RecordedSourceKeys | undefined;
	private specifierResolver: ScriptSpecifierResolver | undefined;
	/**
	 * The `node_modules` entry that links each package folder a file was keyed in, or `null` when none does
	 * ({@link isInstalled}).
	 */
	private readonly linkedByDir = new Map<string, string | null>();
	/** The entry of the root's `node_modules` that holds each package folder, listed at most once, in the build. */
	private installedEntries: ReadonlyMap<string, string> | undefined;
	/** At a sealed start, the real folders of the packages the build recorded as linked, read once ({@link isLinked}). */
	private linkedDirs: readonly string[] | undefined;

	/**
	 * @remarks
	 * The root is resolved once here, so every path this returns starts with the one form of it, with its drive on
	 * Windows, whatever form the caller named it in.
	 */
	constructor(rootDir: string) {
		this.rootDir = path.resolve(rootDir);
	}

	/**
	 * The key of `filePath`, recording its package folder so the key resolves in this process.
	 *
	 * @remarks
	 * A file is keyed by its real path. A process that compiles records the key of each project path that key
	 * arithmetic would not give, such as a route or template reached through a symlink ({@link pathKeys}). A sealed
	 * start keys a project path by that record, or else by its path relative to the root, and reads no file, so it
	 * never touches the build machine's source tree; a path in a package keeps its package key.
	 *
	 * @throws When the file is outside the root and outside any named package, or when its `<name>@<version>` was
	 * already keyed from another folder, where one key would name two files.
	 */
	key(filePath: string): string {
		const absolute = path.resolve(this.rootDir, filePath);
		const key = this.keyAbsolute(absolute);
		if (key === undefined) throw outsideError(this.rootDir, absolute);
		return key;
	}

	/**
	 * The absolute path of `filePath`, spelled from {@link rootDir} when it names the root by its real path.
	 *
	 * @remarks
	 * A bundler reports a file by its real path, while the app's folders are spelled from the configured root, which may
	 * be a link. Only the root's spelling changes, so a link below the root stays the path its file is reached by. The
	 * bundler's real path reaches `compilePageModule` of every Integration, but only HTML Pages respells it so far.
	 *
	 * A sealed start reads no file, so it does not ask for the root's real path and respells nothing.
	 */
	toRootSpelledPath(filePath: string): string {
		const absolute = path.resolve(this.rootDir, filePath);
		if (this.sealed) return absolute;
		const realRoot = this.realRoot();
		if (realRoot === this.rootDir || !isPathInside(absolute, realRoot)) return absolute;
		return path.join(this.rootDir, path.relative(realRoot, absolute));
	}

	/** Whether `filePath` is a project path: inside the root and not under a `node_modules` folder. */
	isProjectPath(filePath: string): boolean {
		return toProjectPath(this.rootDir, path.resolve(this.rootDir, filePath)) !== undefined;
	}

	/**
	 * The key an identity file names: an identity holds its key already, and one created at runtime without a key
	 * holds an absolute file, which is keyed here.
	 */
	toKey(fileOrKey: string): string {
		return path.isAbsolute(fileOrKey) ? this.key(fileOrKey) : fileOrKey;
	}

	/**
	 * The key of `filePath` for a lookup, recording the file's package folder as {@link key} does, so the key resolves
	 * in this process.
	 *
	 * @remarks
	 * Unlike {@link key}, a file outside the root and outside every named package gives `undefined`, not an error. The
	 * rule that one `<name>@<version>` has one folder still holds wherever a folder is recorded. A sealed start keys a
	 * project path as {@link key} does there.
	 *
	 * @throws When the file's `<name>@<version>` was already recorded from another folder.
	 */
	find(filePath: string): string | undefined {
		return this.keyAbsolute(path.resolve(this.rootDir, filePath));
	}

	/**
	 * The file `key` names.
	 *
	 * @throws For a package key whose package this process has not keyed a file of.
	 */
	resolve(key: string): string {
		const file = this.locate(key);
		if (file === undefined) {
			throw new Error(
				`No file for ${key}: this process has not compiled a file of that package, so it cannot tell which folder holds it.`,
			);
		}
		return file;
	}

	/**
	 * The file `key` names, or `undefined` for a package key whose package this process has not keyed a file of.
	 * An absolute path, as a runtime identity holds, names itself.
	 *
	 * @remarks
	 * For the files a process watches: a file it never compiled cannot change under it, so leaving it out loses no
	 * edit, and `ecopages start`, which compiles nothing, watches nothing.
	 */
	locate(key: string): string | undefined {
		if (path.isAbsolute(key)) return key;
		const { prefix, segments } = splitKey(key);
		if (prefix === '') return path.join(this.rootDir, ...segments);
		const packageDir = this.packages.get(prefix.slice(PACKAGE_KEY_PREFIX.length, -1));
		return packageDir === undefined ? undefined : path.join(packageDir, ...segments);
	}

	/**
	 * The key of a path a Component in the folder `dirKey` declares: relative to that folder, or absolute.
	 *
	 * @remarks
	 * A process that compiles keys the file itself, so a path that climbs out of the root or the package, or reaches a
	 * `node_modules` folder or a symlink, gets the file's one key, and it records each key that key arithmetic
	 * ({@link joinSourceKey}) would not give, every absolute path's included. A sealed start reads those from the
	 * build ({@link seal}) and touches no file; any other path it joins.
	 *
	 * An absolute path in the root is spelled from the root, so the record holds in a start at another root: a project
	 * path keys as {@link key} keys it, through {@link pathKeys} for a symlink, and any other is recorded under
	 * {@link ROOT_SPELLING} and its path relative to the root.
	 *
	 * A denied file is refused here, by the path as written: the key holds the real path, which no longer tells that a
	 * link was denied.
	 *
	 * @throws When the path leads to a denied file; in a sealed start, for a path that needs the build's record and has
	 * none.
	 */
	declared(dirKey: string, declaredPath: string): string {
		const from = this.sealed ? undefined : this.locate(dirKey);
		if (from !== undefined) assertBrowserScriptAllowed(this.rootDir, path.resolve(from, declaredPath));
		const absolute = path.isAbsolute(declaredPath);
		if (absolute && this.isProjectPath(declaredPath)) return this.key(declaredPath);
		const spelling = absolute ? this.rootSpelling(declaredPath) : declaredPath;
		const joined = absolute ? undefined : joinSourceKey(dirKey, declaredPath);
		if (this.sealed) return this.recordedDeclaration(this.sealed, dirKey, declaredPath, spelling, joined);
		const dir = absolute ? undefined : this.locate(dirKey);
		if (!absolute && dir === undefined) return joined ?? this.resolve(dirKey);
		const key = this.key(dir === undefined ? declaredPath : path.join(dir, declaredPath));
		if (key !== joined) {
			const declared = this.declaredByDir.get(dirKey) ?? new Map<string, string>();
			this.declaredByDir.set(dirKey, declared.set(spelling, key));
		}
		return key;
	}

	/**
	 * The key of a script `src` the file `declaringKey` declares: as {@link declared} keys a path, or, for a package
	 * specifier ({@link isScriptPackageSpecifier}), the key of the file the specifier resolves to from the declaring
	 * folder.
	 *
	 * @remarks
	 * A process that compiles resolves the specifier and records the key under the specifier, as it does a path key
	 * arithmetic would not give, so a sealed start finds it in the build's record and resolves nothing: the package may
	 * not be installed where it runs.
	 *
	 * A denied file is refused, a package's included, by the path the script names.
	 *
	 * @throws When the script leads to a denied file; when no installed package provides the specifier, naming it and
	 * the declaring file; in a sealed start, for a specifier the build did not record.
	 */
	declaredScript(declaringKey: string, src: string): string {
		const dirKey = sourceKeyDir(declaringKey);
		if (!isScriptPackageSpecifier(src)) return this.declared(dirKey, src);
		const spelling = `${SPECIFIER_SPELLING}${src}`;
		if (this.sealed) return this.recordedDeclaration(this.sealed, dirKey, src, spelling, undefined);
		if (!this.specifierResolver) {
			throw new Error(
				`[ecopages] ${declaringKey}: the script \`${src}\` names a package, which only ecopages build and ecopages dev resolve. Run \`ecopages build\` first, or start the built app.`,
			);
		}
		const file = this.specifierResolver(this.rootDir, this.resolve(dirKey), src, declaringKey);
		assertBrowserScriptAllowed(this.rootDir, file);
		const key = this.key(file);
		this.declaredByDir.set(
			dirKey,
			(this.declaredByDir.get(dirKey) ?? new Map<string, string>()).set(spelling, key),
		);
		return key;
	}

	/**
	 * The key the build recorded for a declaration, or else the key `joined` by key arithmetic.
	 *
	 * @throws For a declaration that needs the build's record and has none.
	 */
	private recordedDeclaration(
		recorded: RecordedSourceKeys,
		dirKey: string,
		declaredPath: string,
		spelling: string,
		joined: string | undefined,
	): string {
		const key = recorded.declared[dirKey]?.[spelling] ?? joined;
		if (key !== undefined) return key;
		throw new Error(
			`The production build did not record ${declaredPath}, declared from ${dirKey}. Run \`ecopages build\` again.`,
		);
	}

	/** How {@link declared} records the absolute path `declaredPath`: from the root when it is in the root. */
	private rootSpelling(declaredPath: string): string {
		const resolved = path.resolve(declaredPath);
		return isPathInside(resolved, this.rootDir)
			? `${ROOT_SPELLING}${path.relative(this.rootDir, resolved)}`
			: resolved;
	}

	/** The declared keys that key arithmetic would not give, by declaring folder and path, for {@link seal}. */
	declaredKeys(): Record<string, Record<string, string>> {
		return Object.fromEntries(
			[...this.declaredByDir].map(([dirKey, declared]) => [dirKey, Object.fromEntries(declared)]),
		);
	}

	/**
	 * The keys a sealed start could not compute without reading the source tree, by path relative to the root, for
	 * {@link seal}: those of project paths that key arithmetic would not give, and those of paths outside the root in no
	 * installed package.
	 *
	 * @remarks
	 * A project path is inside the root and not under a `node_modules` folder; its key differs from its relative path
	 * when it reaches its file through a symlink. A path outside the root in no installed package lies in a source
	 * folder beside the root, such as a `srcDir` of `../shared-site`, which a deploy need not hold.
	 */
	pathKeys(): Record<string, string> {
		return Object.fromEntries(this.keysByPath);
	}

	/**
	 * The entries of the root's `node_modules` that link a package from a folder outside every `node_modules`, as a
	 * workspace links one, that this process keyed a file of, for {@link seal}: named as installed, so an alias is
	 * recorded as the alias.
	 *
	 * @remarks
	 * A sealed start keys a file of such a package by its real path, outside the root, only when the build recorded
	 * the package here: it then reads the one `node_modules` entry of each, never a listing of `node_modules`.
	 */
	linkedPackages(): string[] {
		return [...new Set([...this.linkedByDir.values()].filter((entry) => entry !== null))].sort();
	}

	/**
	 * Gives {@link declaredScript} the resolver of the package specifiers a script declares.
	 *
	 * @remarks
	 * The build and dev runtimes set it, so the resolver and its dependencies stay out of a start.
	 */
	useSpecifierResolver(resolver: ScriptSpecifierResolver): void {
		this.specifierResolver = resolver;
	}

	/**
	 * Makes {@link key}, {@link find} and {@link declared} read the keys the build recorded and touch no file under
	 * the root, as `ecopages start` does once it seals its ledger.
	 */
	seal(recorded: RecordedSourceKeys): void {
		this.sealed = recorded;
	}

	/** The folder of each package this process keyed a file of, by `<name>@<version>`, for {@link adoptPackageFolders}. */
	packageFolders(): Record<string, string> {
		return Object.fromEntries(this.packages);
	}

	/**
	 * Records the package folders another process of the same build keyed, so their keys resolve here.
	 *
	 * @remarks
	 * For a worker that renders for a build: it imports the modules the build compiled and compiles none itself, so
	 * it has keyed no package.
	 *
	 * @throws When a `<name>@<version>` was already keyed from another folder.
	 */
	adoptPackageFolders(folders: Record<string, string>): void {
		for (const [packageId, packageDir] of Object.entries(folders)) this.recordPackage(packageId, packageDir);
	}

	private recordPackage(packageId: string, packageDir: string): void {
		const recorded = this.packages.get(packageId);
		if (recorded === undefined) {
			this.packages.set(packageId, packageDir);
			return;
		}
		if (recorded !== packageDir) {
			throw new Error(
				`Two installed copies of "${packageId}" were found at ${recorded} and ${packageDir}, so one key would name two files. Make the app use one copy of ${packageId}: align the versions of its peer dependencies too, since a package manager installs one copy per set of peers.`,
			);
		}
	}

	/**
	 * @remarks
	 * The build records the key of a path {@link pathKeys} holds as it keys the path.
	 */
	private keyAbsolute(absolute: string): string | undefined {
		const projectPath = toProjectPath(this.rootDir, absolute);
		if (this.sealed) return this.sealedKey(this.sealed, absolute, projectPath);
		const file = describeSourceFile(this.realRoot(), absolute);
		if (!file) return undefined;
		if (file.packageId && file.packageDir) this.recordPackage(file.packageId, file.packageDir);
		if (projectPath !== undefined ? file.key !== projectPath : !this.isInstalled(absolute, file)) {
			this.keysByPath.set(path.relative(this.rootDir, absolute), file.key);
		}
		return file.key;
	}

	/**
	 * The key of `absolute` at a sealed start: the one the build recorded for it, the project path itself, or, under a
	 * `node_modules` folder or in a linked package the build recorded ({@link isLinked}), its package key.
	 *
	 * @remarks
	 * It compares a package file's real path with the root as named, not with the root's real path: reading that would
	 * read outside the build. A path outside the root that is in neither and that the build did not record has no key,
	 * and nothing of it is read: it may lie in a source folder the deploy left out.
	 */
	private sealedKey(
		sealed: RecordedSourceKeys,
		absolute: string,
		projectPath: string | undefined,
	): string | undefined {
		const relative = path.relative(this.rootDir, absolute);
		const recorded = sealed.files?.[relative] ?? sealed.paths[relative];
		if (recorded !== undefined) return recorded;
		if (projectPath !== undefined) return projectPath;
		if (!absolute.split('/').includes('node_modules') && !this.isLinked(sealed, absolute)) return undefined;
		const file = describeSourceFile(this.rootDir, absolute, true);
		if (file?.packageId && file.packageDir) this.recordPackage(file.packageId, file.packageDir);
		return file === undefined ? undefined : (sealed.compiled?.[file.key] ?? file.key);
	}

	/**
	 * Whether `absolute`, the path of `file`, is in an installed package: under a `node_modules` folder, or in the real
	 * folder of a package the root's `node_modules` links, as a workspace links one, which is recorded by its entry
	 * there ({@link linkedPackages}).
	 *
	 * @remarks
	 * It reads the entry named as the package's `package.json` names it, once per package folder. Only when that entry
	 * leads elsewhere, as for a package installed under an alias (`"ui": "npm:@acme/ui@..."`), does it list
	 * `node_modules`, once per process: the build may, a sealed start never does.
	 */
	private isInstalled(absolute: string, file: SourceFile): boolean {
		const { packageName, packageDir } = file;
		if (packageName === undefined || packageDir === undefined || packageDir.split('/').includes('node_modules')) {
			return absolute.split('/').includes('node_modules');
		}
		let entry = this.linkedByDir.get(packageDir);
		if (entry === undefined) {
			const installed = path.join(this.rootDir, 'node_modules', packageName);
			entry =
				fileSystem.exists(installed) && fileSystem.realpath(installed) === packageDir
					? packageName
					: (this.listInstalledEntries().get(packageDir) ?? null);
			this.linkedByDir.set(packageDir, entry);
		}
		return entry !== null || absolute.split('/').includes('node_modules');
	}

	private listInstalledEntries(): ReadonlyMap<string, string> {
		this.installedEntries ??= listInstalledPackageEntries(path.join(this.rootDir, 'node_modules'));
		return this.installedEntries;
	}

	/** Whether `absolute` is in the real folder of a linked package the build recorded ({@link linkedPackages}). */
	private isLinked(sealed: RecordedSourceKeys, absolute: string): boolean {
		this.linkedDirs ??= (sealed.linkedPackages ?? []).flatMap((name) => {
			const installed = path.join(this.rootDir, 'node_modules', name);
			return fileSystem.exists(installed) ? [fileSystem.realpath(installed)] : [];
		});
		return this.linkedDirs.some((dir) => isPathInside(absolute, dir));
	}

	private realRoot(): string {
		this.realRootDir ??= toRealPath(this.rootDir);
		return this.realRootDir;
	}
}

/**
 * The entry name, `@scope/name` included, of each package `nodeModules` holds, by the package's real folder.
 *
 * @remarks
 * Reads only `nodeModules`: an entry is listed by its real path, so a package a workspace links in is found without
 * reading the folder it links to.
 */
function listInstalledPackageEntries(nodeModules: string): Map<string, string> {
	const entries = new Map<string, string>();
	const list = (dir: string) => (fileSystem.exists(dir) ? fileSystem.readdir(dir) : []);
	for (const entry of list(nodeModules)) {
		if (entry.name.startsWith('.')) continue;
		const names = entry.name.startsWith('@')
			? list(path.join(nodeModules, entry.name)).map((scoped) => `${entry.name}/${scoped.name}`)
			: [entry.name];
		for (const name of names) {
			const packageDir = path.join(nodeModules, name);
			if (fileSystem.exists(packageDir)) entries.set(fileSystem.realpath(packageDir), name);
		}
	}
	return entries;
}

/** The path of `absolute` relative to `rootDir` when it is a project path: inside the root and not under `node_modules`. */
function toProjectPath(rootDir: string, absolute: string): string | undefined {
	if (!isPathInside(absolute, rootDir)) return undefined;
	const relative = path.relative(rootDir, absolute);
	return relative !== '' && !relative.split('/').includes('node_modules') ? relative : undefined;
}

/**
 * @param root - The root's real path, or the root as named, which a sealed start compares against.
 * @param asNamed - Whether `root` is the root as named: a file is then in it by its real path or by `absolute`, so a
 * file under `node_modules` there keeps the key it has when `root` is real.
 */
function describeSourceFile(root: string, absolute: string, asNamed = false): SourceFile | undefined {
	const realFile = toRealPath(absolute);
	const inRoot = (asNamed ? [realFile, absolute] : [realFile]).find((file) => isPathInside(file, root));
	const relative = inRoot === undefined ? undefined : path.relative(root, inRoot);
	if (relative !== undefined && !relative.split('/').includes('node_modules')) return { key: relative };
	const packageDir = findPackageRoot(realFile);
	if (packageDir === undefined) return relative === undefined ? undefined : { key: relative };
	const identity = readPackageIdentity(path.join(packageDir, 'package.json'))!;
	const packageId = identity.version ? `${identity.name}@${identity.version}` : identity.name;
	return {
		key: `${PACKAGE_KEY_PREFIX}${packageId}/${path.relative(packageDir, realFile)}`,
		packageId,
		packageName: identity.name,
		packageDir,
	};
}

function outsideError(rootDir: string, absolute: string): Error {
	return new Error(
		`${absolute} is outside the app root ${rootDir} and outside any package with a name, so neither ecopages build nor ecopages dev can name it by a path that survives a move. Move the file under the app root, or into a package whose package.json has a name.`,
	);
}

/**
 * Splits a key into its namespace, `''` for the app root or `package:<id>/` for a package, and the path segments
 * inside it.
 */
function splitKey(key: string): { prefix: string; segments: string[] } {
	if (!key.startsWith(PACKAGE_KEY_PREFIX)) return { prefix: '', segments: key.split('/').filter(Boolean) };
	const rest = key.slice(PACKAGE_KEY_PREFIX.length).split('/');
	const idLength = rest[0]?.startsWith('@') ? 2 : 1;
	return {
		prefix: `${PACKAGE_KEY_PREFIX}${rest.slice(0, idLength).join('/')}/`,
		segments: rest.slice(idLength).filter(Boolean),
	};
}

function joinKey(prefix: string, segments: string[]): string {
	if (prefix === '') return segments.join('/');
	return segments.length === 0 ? prefix.slice(0, -1) : `${prefix}${segments.join('/')}`;
}

/**
 * The real path of `file`: for a file not on disk, the real path of its nearest folder that is, joined with the rest
 * of the path.
 */
function toRealPath(file: string): string {
	const missing: string[] = [];
	let existing = file;
	while (!fileSystem.exists(existing)) {
		const parent = path.dirname(existing);
		if (parent === existing) return file;
		missing.unshift(path.basename(existing));
		existing = parent;
	}
	return path.join(fileSystem.realpath(existing), ...missing);
}
