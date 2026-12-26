import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { toPackageRootSpecifier } from '../../plugins/package-specifier.ts';
import { resolveLinkedPackageRoot } from '../../utils/linked-package.ts';
import { findPackageRoot } from '../../utils/package-path.ts';

const appDeclaredPackageCache = new Map<string, Set<string>>();
const appWorkspacePackageCache = new Map<string, Set<string>>();

function getDeclaredAppPackages(rootDir: string): Set<string> {
	const cacheKey = path.resolve(rootDir);
	const cached = appDeclaredPackageCache.get(cacheKey);
	if (cached) {
		return cached;
	}

	const packageJsonPath = path.resolve(rootDir, 'package.json');
	const declaredPackages = new Set<string>();

	try {
		const packageJson = JSON.parse(fileSystem.readFileSync(packageJsonPath)) as Record<string, unknown>;
		for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const) {
			const entries = packageJson[field];
			if (!entries || typeof entries !== 'object') {
				continue;
			}

			for (const packageName of Object.keys(entries as Record<string, unknown>)) {
				declaredPackages.add(packageName);
			}
		}
	} catch {
		appDeclaredPackageCache.set(cacheKey, declaredPackages);
		return declaredPackages;
	}

	appDeclaredPackageCache.set(cacheKey, declaredPackages);
	return declaredPackages;
}

/**
 * Returns the set of workspace packages declared in the app's package.json.
 *
 * Workspace packages are identified by the `workspace:` protocol in their
 * version specifier (e.g., `"workspace:*"`, `"workspace:^1.0.0"`), or by an
 * installed folder outside every `node_modules`, as npm and Yarn link a
 * workspace under a plain range. These packages are typically source-only and
 * must be bundled rather than externalized.
 */
function getWorkspacePackages(rootDir: string): Set<string> {
	const cacheKey = path.resolve(rootDir);
	const cached = appWorkspacePackageCache.get(cacheKey);
	if (cached) {
		return cached;
	}

	const packageJsonPath = path.resolve(rootDir, 'package.json');
	const workspacePackages = new Set<string>();

	try {
		const packageJson = JSON.parse(fileSystem.readFileSync(packageJsonPath)) as Record<string, unknown>;
		for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const) {
			const entries = packageJson[field];
			if (!entries || typeof entries !== 'object') {
				continue;
			}

			for (const [packageName, version] of Object.entries(entries as Record<string, unknown>)) {
				const isWorkspaceRange = typeof version === 'string' && version.startsWith('workspace:');
				if (isWorkspaceRange || resolveLinkedPackageRoot(rootDir, packageName) !== undefined) {
					workspacePackages.add(packageName);
				}
			}
		}
	} catch {
		appWorkspacePackageCache.set(cacheKey, workspacePackages);
		return workspacePackages;
	}

	appWorkspacePackageCache.set(cacheKey, workspacePackages);
	return workspacePackages;
}

/**
 * Returns true if the given specifier is a workspace package.
 *
 * A workspace package is linked into the app, and is typically source-only,
 * requiring bundling rather than externalization.
 */
export function isWorkspacePackageImport(specifier: string, rootDir: string): boolean {
	return getWorkspacePackages(rootDir).has(toPackageRootSpecifier(specifier));
}

export function isDeclaredAppPackageImport(specifier: string, rootDir: string): boolean {
	return getDeclaredAppPackages(rootDir).has(toPackageRootSpecifier(specifier));
}

const ownDependencyCache = new Map<string, Set<string>>();

/** The `dependencies` of the package that holds `directory`, or none when that is the app at `rootDir`. */
function getOwnDependencies(directory: string, rootDir: string): Set<string> {
	const cacheKey = `${directory}\0${rootDir}`;
	const cached = ownDependencyCache.get(cacheKey);
	if (cached) return cached;
	const packageRoot = findPackageRoot(path.join(directory, 'package.json'));
	const { dependencies = {} } =
		packageRoot === undefined || fileSystem.realpath(packageRoot) === fileSystem.realpath(rootDir)
			? {}
			: (JSON.parse(fileSystem.readFileSync(path.join(packageRoot, 'package.json'))) as {
					dependencies?: Record<string, unknown>;
				});
	const names = new Set(Object.keys(dependencies));
	ownDependencyCache.set(cacheKey, names);
	return names;
}

/**
 * Whether `importer` is in a package other than the app at `rootDir` that lists the package of `specifier` in its
 * `dependencies`, and so may have another version of it installed than the app.
 *
 * @remarks
 * A linked package can also hold a copy of a peer, such as React, that it develops with. The peer is the app's to give,
 * so only `dependencies` count.
 */
export function isOwnPackageDependency(specifier: string, importer: string, rootDir: string): boolean {
	return getOwnDependencies(path.dirname(importer), rootDir).has(toPackageRootSpecifier(specifier));
}
