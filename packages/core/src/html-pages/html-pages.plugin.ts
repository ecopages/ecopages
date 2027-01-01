import { IntegrationPlugin } from '../plugins/integration-plugin.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { EcoPageFile } from '../types/contracts.ts';
import { requireBuildRuntime } from '../utils/app-runtime.ts';
import { serializeHtmlPageModule } from './html-page-module.ts';
import { createServeIntegration } from './serve.ts';

/**
 * Core-owned Integration for `.html` files: the build half of `@ecopages/core/html-pages/serve`.
 *
 * @remarks
 * `finalizeEcoPagesConfig()` appends it after user Integrations unless one of them
 * already owns `.html`, so apps never register it themselves.
 */
export class HtmlPagesPlugin extends IntegrationPlugin {
	constructor() {
		super({
			serve: { module: '@ecopages/core/html-pages/serve', options: {} },
			serveIntegration: createServeIntegration(),
		});
	}

	/**
	 * Compiles an HTML Page, an `.html` view or the `html.html` template, wherever the file is.
	 *
	 * @remarks
	 * Compiling parses and checks source, so it runs through the build runtime (`BuildRuntime.htmlPages`); a sealed
	 * start revives the recorded module with the serve half instead.
	 */
	override compilePageModule(filePath: string, appConfig: EcoPagesAppConfig): EcoPageFile {
		return requireBuildRuntime(appConfig).htmlPages.loadModule(filePath);
	}

	override serializeCompiledPageModule(
		module: EcoPageFile,
		context: { rootDir: string; filePath: string },
	): { contents: string } {
		return { contents: `${JSON.stringify(serializeHtmlPageModule(module, context.rootDir))}\n` };
	}
}
