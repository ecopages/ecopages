import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

const CORE_PACKAGE_NAME = '@ecopages/core';
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const;

const dependsOnCoreByManifest = new Map<string, boolean>();

function nearestPackageManifest(file: string): string | undefined {
	let dir = path.dirname(file);
	while (true) {
		const manifest = path.join(dir, 'package.json');
		if (fileSystem.exists(manifest)) return manifest;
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
	const manifest = nearestPackageManifest(file);
	if (!manifest) return false;
	const cached = dependsOnCoreByManifest.get(manifest);
	if (cached !== undefined) return cached;
	let result = false;
	try {
		const packageJson = JSON.parse(fileSystem.readFileSync(manifest).toString()) as Record<string, unknown>;
		result =
			packageJson.name === CORE_PACKAGE_NAME ||
			DEPENDENCY_FIELDS.some((field) => {
				const entries = packageJson[field];
				return typeof entries === 'object' && entries !== null && CORE_PACKAGE_NAME in entries;
			});
	} catch {
		result = false;
	}
	dependsOnCoreByManifest.set(manifest, result);
	return result;
}
