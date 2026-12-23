import type { DevTransformBundleContributor } from '@ecopages/core/integration/build';
import { foreignBoundaryVariant } from '@ecopages/core/integration/browser-graph';
import { path } from '@ecopages/file-system/path';
import { BOOTSTRAP_PACKAGE, FOREIGN_BOUNDARY_PACKAGE, SOLID_PLUGIN_NAME } from '../solid.constants.ts';

/**
 * What Solid adds to the development server.
 *
 * @remarks
 * The app's build plugins compile each module. The packages are declared, since the server builds the packages it
 * knows together: one it finds later moves to a new build, and the browser would load Solid twice.
 */
export function createSolidDevTransformContributor(options: {
	owns: (file: string) => boolean;
}): DevTransformBundleContributor {
	const boundaryVariant = foreignBoundaryVariant(SOLID_PLUGIN_NAME);
	return {
		ownsModule: (sourcePath, variant) => variant === boundaryVariant || options.owns(sourcePath),
		getVendorEntries: () => ({
			resolveFrom: path.dirname(path.fromFileUrl(import.meta.url)),
			specifiers: ['solid-js', '@solidjs/web', BOOTSTRAP_PACKAGE, FOREIGN_BOUNDARY_PACKAGE],
		}),
	};
}
