import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

const CORE_PACKAGE_NAME = '@ecopages/core';
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const;

const manifestByPath = new Map<string, Record<string, unknown> | undefined>();
const dependsOnCoreByManifest = new Map<string, boolean>();

function readManifest(manifest: string): Record<string, unknown> | undefined {
	if (manifestByPath.has(manifest)) return manifestByPath.get(manifest);
	let parsed: Record<string, unknown> | undefined;
	try {
		parsed = JSON.parse(fileSystem.readFileSync(manifest).toString()) as Record<string, unknown>;
	} catch {
		parsed = undefined;
	}
	manifestByPath.set(manifest, parsed);
	return parsed;
}

/**
 * The manifest of the package that holds `file`: the nearest `package.json` with a `name`.
 *
 * @remarks
 * A package may ship a nested `package.json` that only sets `"type"`, such as `dist/package.json`; that one does not
 * name the package or its dependencies, so the walk goes past it.
 */
function packageManifest(file: string): string | undefined {
	let dir = path.dirname(file);
	while (true) {
		const manifest = path.join(dir, 'package.json');
		if (fileSystem.exists(manifest) && typeof readManifest(manifest)?.name === 'string') return manifest;
		const parent = path.dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

/**
 * Whether the package that holds `file` is core, or declares core as a dependency or peer dependency.
 *
 * @remarks
 * The server graph bundles exactly these packages. Each holds one core instance only when it imports the graph's
 * own copy: left external, an Integration or a package built on core would load a second, native core beside it.
 * Every other package, compiled or not, keeps the graph's ordinary rules. Answered once per package manifest.
 */
export function dependsOnCore(file: string): boolean {
	const manifest = packageManifest(file);
	if (!manifest) return false;
	const cached = dependsOnCoreByManifest.get(manifest);
	if (cached !== undefined) return cached;
	const packageJson = readManifest(manifest) ?? {};
	const result =
		packageJson.name === CORE_PACKAGE_NAME ||
		DEPENDENCY_FIELDS.some((field) => {
			const entries = packageJson[field];
			return typeof entries === 'object' && entries !== null && CORE_PACKAGE_NAME in entries;
		});
	dependsOnCoreByManifest.set(manifest, result);
	return result;
}
