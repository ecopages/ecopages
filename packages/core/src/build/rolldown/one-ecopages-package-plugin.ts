import { fileSystem } from '@ecopages/file-system';
import type { ModuleInfo, RolldownPlugin } from 'rolldown';
import { isPathInside } from '../../utils/path-containment.ts';
import { publishedEcopagesPackageIdentityOf } from '../../utils/ecopages-packages.ts';
import { fileFromRolldownModuleId, fromRolldownModuleId } from './rolldown-module-id.ts';

type PackageOrigin = { root: string; file: string; info: ModuleInfo };

function describePackageOrigin({ root, file, info }: PackageOrigin): string {
	const importers = [...info.importers, ...info.dynamicImporters];
	const importer =
		importers.find((id) => {
			const importerFile = fileFromRolldownModuleId(id);
			return importerFile !== undefined && !isPathInside(importerFile, root);
		}) ?? importers[0];
	return importer ? `"${root}" (imported from "${fromRolldownModuleId(importer)}")` : `"${root}" (entry "${file}")`;
}

/**
 * @remarks
 * Resolve links before comparing roots so a workspace import and its physical path count as one installation.
 * The check runs on the full browser graph before tree shaking.
 */
export function createOneEcopagesPackagePlugin(): RolldownPlugin {
	return {
		name: 'ecopages-browser-one-package',
		buildEnd(error) {
			if (error) return;
			const packages = new Map<string, PackageOrigin>();
			for (const id of this.getModuleIds()) {
				const file = fileFromRolldownModuleId(id);
				if (!file) continue;

				const realFile = fileSystem.exists(file) ? fileSystem.realpath(file) : file;
				const owner = publishedEcopagesPackageIdentityOf(realFile);
				if (!owner) continue;
				const first = packages.get(owner.name);
				if (first?.root === owner.root) continue;

				const info = this.getModuleInfo(id);
				if (!info || info.code === null) continue;
				const origin = { root: owner.root, file: realFile, info };
				if (first) {
					this.error(
						`The app-wide browser build found two copies of ${owner.name}: ${describePackageOrigin(first)} and ${describePackageOrigin(origin)}. Align the installed versions so the build uses one package root.`,
					);
				}
				packages.set(owner.name, origin);
			}
		},
	};
}
