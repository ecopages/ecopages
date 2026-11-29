import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import {
	collectViewIntegrations,
	findViewOwner,
	isExemptFromViewReference,
	isViewModule,
	viewExtensionFilter,
	viewReferenceModuleSource,
} from './view-reference.ts';

export const IMPORTED_VIEW_PLUGIN_NAME = 'ecopages-imported-views';

const importedViewPaths = new WeakMap<EcoPagesAppConfig, Set<string>>();

/** Paths the server-entry plugin turned into view references for this app. */
export function getImportedViewPaths(appConfig: EcoPagesAppConfig): readonly string[] {
	return [...(importedViewPaths.get(appConfig) ?? [])];
}

export function clearImportedViewPaths(appConfig: EcoPagesAppConfig): void {
	importedViewPaths.delete(appConfig);
}

function recordImportedViewPath(appConfig: EcoPagesAppConfig, filePath: string): void {
	const resolvedPath = path.resolve(filePath);
	const paths = importedViewPaths.get(appConfig);
	if (paths) {
		paths.add(resolvedPath);
		return;
	}
	importedViewPaths.set(appConfig, new Set([resolvedPath]));
}

/**
 * Turns Integration-owned imports in the server-entry graph into view references.
 * A file without a default export is not a view and stays a real module.
 *
 * @remarks
 * The server-entry scan and bundle use the same load hook. The scan supplies the View References to
 * the production server-modules map. Page and route-module builds compile the views themselves.
 */
export function createImportedViewPlugin(
	appConfig: EcoPagesAppConfig,
	options: { entryPath?: string } = {},
): EcoBuildPlugin {
	const integrations = collectViewIntegrations(appConfig.integrations);
	const extensions = [...new Set(integrations.flatMap((integration) => [...integration.extensions]))];
	const entryPath = options.entryPath ? path.resolve(options.entryPath) : undefined;

	if (extensions.length === 0) {
		return {
			name: IMPORTED_VIEW_PLUGIN_NAME,
			environments: ['server'],
			setup() {},
		};
	}

	const filter = viewExtensionFilter(extensions);

	return {
		name: IMPORTED_VIEW_PLUGIN_NAME,
		environments: ['server'],
		cacheKey: JSON.stringify(extensions),
		setup(build) {
			build.onLoad({ filter }, (args) => {
				if (isExemptFromViewReference(args.path, { entryPath, appRoot: appConfig.rootDir })) {
					return undefined;
				}
				const owner = findViewOwner(integrations, args.path);
				if (!owner || !isViewModule(args.path, fileSystem.readFileSync(args.path))) {
					return undefined;
				}
				recordImportedViewPath(appConfig, args.path);
				return {
					contents: viewReferenceModuleSource(args.path, owner.name, appConfig.rootDir),
					loader: 'js',
				};
			});
		},
	};
}
