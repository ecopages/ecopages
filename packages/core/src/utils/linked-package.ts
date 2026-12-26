import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';

/**
 * The real folder of the dependency `name` of the package at `packageRoot`, when it is linked: one that lies outside
 * every `node_modules`, however its version range is written.
 */
export function resolveLinkedPackageRoot(packageRoot: string, name: string): string | undefined {
	if (!/^(?:@[^/]+\/)?[^/]+$/u.test(name) || name.startsWith('.')) return undefined;
	let directory = path.resolve(packageRoot);
	while (true) {
		const installed = path.join(directory, 'node_modules', name);
		if (fileSystem.exists(path.join(installed, 'package.json'))) {
			const realRoot = fileSystem.realpath(installed);
			return realRoot.split('/').includes('node_modules') ? undefined : realRoot;
		}
		const parent = path.dirname(directory);
		if (parent === directory) return undefined;
		directory = parent;
	}
}
