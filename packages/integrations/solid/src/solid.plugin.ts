import type { IntegrationRuntimeContext } from '@ecopages/core/integration';
import { createForeignBoundaryPlugin, createForeignModuleReader } from '@ecopages/core/integration/browser-graph';
import { IntegrationPlugin, type EcoBuildPlugin } from '@ecopages/core/integration/build';
import { findIntegrationForFile } from '@ecopages/core/serve';
import {
	createLazyImportPlugin,
	createLazyModuleIdPlugin,
	createServerOnlyCodePlugin,
	createSolidCompilerPlugin,
} from './build/compiler-plugins.ts';
import { createSolidDevTransformContributor } from './dev/dev-transform-contributor.ts';
import { SolidHmrStrategy } from './dev/solid-hmr-strategy.ts';
import { isRootOfDocument } from './root/root-assets.ts';
import { createSolidOwnership } from './solid-ownership.ts';
import { createServeIntegration, type SolidOptions } from './serve.ts';
import { FOREIGN_BOUNDARY_PACKAGE, SOLID_PLUGIN_NAME } from './solid.constants.ts';

export type { SolidOptions } from './serve.ts';

/** The build half of the Solid Integration. */
export class SolidPlugin extends IntegrationPlugin {
	constructor(options: SolidOptions = {}) {
		super({
			serve: { module: '@ecopages/solid/serve', options },
			serveIntegration: createServeIntegration(options),
		});
	}

	override plugins(app: IntegrationRuntimeContext['appConfig']): EcoBuildPlugin[] {
		const ownerOf = (file: string) => findIntegrationForFile(app.integrations, file)?.name;
		const owns = createSolidOwnership(app.integrations);
		return [
			createServerOnlyCodePlugin({ owns }),
			createForeignBoundaryPlugin({
				boundary: { integration: SOLID_PLUGIN_NAME, module: FOREIGN_BOUNDARY_PACKAGE },
				projectRoot: app.rootDir,
				isForeignFile: (file) => ![undefined, SOLID_PLUGIN_NAME].includes(ownerOf(file)),
				foreignModuleOf: createForeignModuleReader({ rootDir: app.rootDir, integrationOf: ownerOf }),
				graphOf: () => ({ owns, shares: (file) => !owns(file) }),
			}),
			createLazyImportPlugin(),
			createLazyModuleIdPlugin(app),
			createSolidCompilerPlugin('server', { owns }),
			createSolidCompilerPlugin('browser', { owns }),
		];
	}

	override hmr(context: IntegrationRuntimeContext): void {
		super.hmr(context);
		const manager = context.runtime.build?.hmr;
		if (!manager) return;
		const owns = createSolidOwnership(context.appConfig.integrations);
		const strategy = new SolidHmrStrategy(manager.getDefaultContext(), {
			owns,
			isHydrated: (file) => isRootOfDocument(context.appConfig, file),
		});
		manager.registerStrategy(strategy);
		const browserPlugins = this.plugins(context.appConfig).filter(
			({ environments }) => !environments || environments.includes('browser'),
		);
		manager.registerDevTransformContributor(createSolidDevTransformContributor({ owns, strategy, browserPlugins }));
	}
}

/** Registers Solid in `eco.config.ts`. */
export const solidPlugin = (options?: SolidOptions): SolidPlugin => new SolidPlugin(options);
