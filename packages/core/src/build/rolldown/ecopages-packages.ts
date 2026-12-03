import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

export const ECOPAGES_PACKAGE_SCOPE = '@ecopages/';

/** Modules the runtime loads natively: JavaScript, and TypeScript that Node strips. */
export const NATIVE_MODULE_PATTERN = /\.(?:[cm]?js|m?ts)$/u;

type PackageManifest = { name?: unknown; private?: unknown };

const manifestByDir = new Map<string, PackageManifest | undefined>();

/**
 * The manifest of the package that holds `file`: the nearest `package.json` with a `name`.
 *
 * @remarks
 * A package may ship a nested `package.json` that only sets `"type"`, such as `dist/package.json`, so the walk goes
 * past one without a name. Answered once per directory.
 */
function owningManifest(file: string): PackageManifest | undefined {
	const visited: string[] = [];
	let found: PackageManifest | undefined;
	for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
		if (manifestByDir.has(dir)) {
			found = manifestByDir.get(dir);
			break;
		}
		visited.push(dir);
		const manifestPath = path.join(dir, 'package.json');
		if (fileSystem.exists(manifestPath)) {
			const manifest = JSON.parse(fileSystem.readFileSync(manifestPath).toString()) as PackageManifest;
			if (typeof manifest.name === 'string') {
				found = manifest;
				break;
			}
		}
		if (path.dirname(dir) === dir) break;
	}
	for (const dir of visited) manifestByDir.set(dir, found);
	return found;
}

/** Whether the package that holds `file` is private. */
export function isPrivatePackageFile(file: string): boolean {
	return owningManifest(file)?.private === true;
}

/**
 * The name of the published Ecopages package whose module `file` is, or `undefined` for any other file.
 *
 * @remarks
 * Only modules the runtime loads natively count: a package's stylesheet or JSX file is compiled with the app.
 */
export function publishedEcopagesPackageOf(file: string): string | undefined {
	if (!NATIVE_MODULE_PATTERN.test(file)) return undefined;
	const manifest = owningManifest(file);
	return typeof manifest?.name === 'string' &&
		manifest.name.startsWith(ECOPAGES_PACKAGE_SCOPE) &&
		manifest.private !== true
		? manifest.name
		: undefined;
}
