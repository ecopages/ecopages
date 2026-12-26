import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

export const ECOPAGES_PACKAGE_SCOPE = '@ecopages/';

/** Modules the runtime loads natively: JavaScript, and TypeScript that Node strips. */
export const NATIVE_MODULE_PATTERN = /\.(?:[cm]?js|m?ts)$/u;

type PackageManifest = { name?: unknown; private?: unknown };

type OwningPackage = { name: string; private: boolean; root: string };

const packageByDir = new Map<string, OwningPackage | undefined>();

/**
 * The package that holds `file`, identified by the nearest `package.json` with a `name`.
 *
 * @remarks
 * A package may ship a nested `package.json` that only sets `"type"`, such as `dist/package.json`, so the walk goes
 * past one without a name. Answered once per directory.
 */
function owningPackage(file: string): OwningPackage | undefined {
	const visited: string[] = [];
	let found: OwningPackage | undefined;
	for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
		if (packageByDir.has(dir)) {
			found = packageByDir.get(dir);
			break;
		}
		visited.push(dir);
		const manifestPath = path.join(dir, 'package.json');
		if (fileSystem.exists(manifestPath)) {
			const manifest = JSON.parse(fileSystem.readFileSync(manifestPath).toString()) as PackageManifest;
			if (typeof manifest.name === 'string') {
				found = { name: manifest.name, private: manifest.private === true, root: dir };
				break;
			}
		}
		if (path.dirname(dir) === dir) break;
	}
	for (const dir of visited) packageByDir.set(dir, found);
	return found;
}

/** Whether the package that holds `file` is private. */
export function isPrivatePackageFile(file: string): boolean {
	return owningPackage(file)?.private === true;
}

/**
 * The name of the published Ecopages package whose module `file` is, or `undefined` for any other file.
 *
 * @remarks
 * Only modules the runtime loads natively count: a package's stylesheet or JSX file is compiled with the app.
 */
export function publishedEcopagesPackageOf(file: string): string | undefined {
	if (!NATIVE_MODULE_PATTERN.test(file)) return undefined;
	return publishedEcopagesPackageIdentityOf(file)?.name;
}

export function publishedEcopagesPackageIdentityOf(file: string): { name: string; root: string } | undefined {
	const owner = owningPackage(file);
	return owner && !owner.private && owner.name.startsWith(ECOPAGES_PACKAGE_SCOPE) ? owner : undefined;
}

/**
 * Whether an import of an Ecopages package stays external, so the runtime loads the package itself, from where it is
 * installed or linked.
 *
 * @remarks
 * Core and the Ecopages packages are normal packages in every server build: bundling one would give the output its
 * own copy of core beside the one every other module, Worker and host loads. A workspace link counts too, so the
 * monorepo runs like a published install. The published packages export only modules the runtime loads natively
 * (`check:portability`); a private one is a test fixture, and it and any import that resolves to something else,
 * such as a stylesheet, are compiled with the app.
 */
export function isEcopagesPackageExternal(id: string, resolvedPath: string | undefined): boolean {
	return (
		id.startsWith(ECOPAGES_PACKAGE_SCOPE) &&
		resolvedPath !== undefined &&
		NATIVE_MODULE_PATTERN.test(resolvedPath) &&
		!isPrivatePackageFile(resolvedPath)
	);
}
