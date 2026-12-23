import type { IntegrationRuntimeContext } from '@ecopages/core/integration';
import { IntegrationPlugin, type EcoBuildPlugin } from '@ecopages/core/integration/build';
import { findIntegrationForFile } from '@ecopages/core/serve';
import { createServerOnlyCodePlugin, createSolidCompilerPlugin } from './build/compiler-plugins.ts';
import { createServeIntegration, type SolidOptions } from './serve.ts';
import { SOLID_PLUGIN_NAME } from './solid.constants.ts';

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
		const owns = (file: string) => findIntegrationForFile(app.integrations, file)?.name === SOLID_PLUGIN_NAME;
		return [
			createServerOnlyCodePlugin({ owns }),
			createSolidCompilerPlugin('server', { owns }),
			createSolidCompilerPlugin('browser', { owns }),
		];
	}
}

/** Registers Solid in `eco.config.ts`. */
export const solidPlugin = (options?: SolidOptions): SolidPlugin => new SolidPlugin(options);
