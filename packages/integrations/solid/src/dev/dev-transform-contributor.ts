import type { DevTransformBundleContributor, EcoBuildPlugin } from '@ecopages/core/integration/build';
import { foreignBoundaryVariant } from '@ecopages/core/integration/browser-graph';
import { path } from '@ecopages/file-system/path';
import {
	DEVELOPMENT_BOOTSTRAP_PACKAGE,
	DEVELOPMENT_LATE_BOOTSTRAP_PACKAGE,
	FOREIGN_BOUNDARY_PACKAGE,
	LAZY_COLLECTION_PACKAGE,
	MDX_RUNTIME_PACKAGE,
	REFRESH_PACKAGE,
	ROUTER_BOOTSTRAP_PACKAGE,
	ROUTER_PACKAGE,
	SOLID_PLUGIN_NAME,
} from '../solid.constants.ts';
import { createDevelopmentBuildPlugin } from './development-build-plugin.ts';
import { createRefreshPlugin } from './refresh-plugin.ts';
import type { SolidHmrStrategy } from './solid-hmr-strategy.ts';

const PACKAGE_FOLDER = path.dirname(path.fromFileUrl(import.meta.url));

/**
 * What Solid adds to the development server.
 *
 * @remarks
 * The app's build plugins compile each module, after the refresh of one that updates in place. The builds of packages
 * leave the app's plugins out, so they get those of Solid here: a workspace or linked package may ship its JSX as
 * written. The packages are declared, since the server builds the packages it knows together: one it finds later moves
 * to a new build, and the browser would load Solid twice.
 */
export function createSolidDevTransformContributor(options: {
	owns: (file: string) => boolean;
	strategy: SolidHmrStrategy;
	/** The build plugins of the Integration for browser modules. */
	browserPlugins: readonly EcoBuildPlugin[];
}): DevTransformBundleContributor {
	const boundaryVariant = foreignBoundaryVariant(SOLID_PLUGIN_NAME);
	return {
		ownsModule: (sourcePath, variant) => variant === boundaryVariant || options.owns(sourcePath),
		getModulePlugins: async (sourcePath) =>
			options.strategy.isRefreshable(sourcePath) ? [createRefreshPlugin(sourcePath)] : [],
		getVendorBundlePlugins: async () => [createDevelopmentBuildPlugin(PACKAGE_FOLDER), ...options.browserPlugins],
		getVendorEntries: () => ({
			resolveFrom: PACKAGE_FOLDER,
			specifiers: [
				'solid-js',
				'solid-js/refresh',
				'@solidjs/web',
				LAZY_COLLECTION_PACKAGE,
				MDX_RUNTIME_PACKAGE,
				DEVELOPMENT_BOOTSTRAP_PACKAGE,
				DEVELOPMENT_LATE_BOOTSTRAP_PACKAGE,
				FOREIGN_BOUNDARY_PACKAGE,
				REFRESH_PACKAGE,
				ROUTER_BOOTSTRAP_PACKAGE,
				ROUTER_PACKAGE,
			],
		}),
	};
}
