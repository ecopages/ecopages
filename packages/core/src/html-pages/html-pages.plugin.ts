import { path } from '@ecopages/file-system/path';
import { IntegrationPlugin } from '../plugins/integration-plugin.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { EcoPageFile } from '../types/contracts.ts';
import { requireBuildRuntime } from '../utils/app-runtime.ts';
import { reviveHtmlPageModule, serializeHtmlPageModule, type SerializedHtmlPageModule } from './html-page-module.ts';
import { createServeIntegration } from './serve.ts';

/**
 * Core-owned Integration for `.html` Filesystem Routes: the build half of `@ecopages/core/html-pages/serve`.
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
	 * Compiles Pages under the pages directory and the `html.html` template.
	 *
	 * @remarks
	 * Compiling parses and checks source, so it runs through the build runtime (`BuildRuntime.htmlPages`); a sealed
	 * start revives the recorded module instead ({@link reviveCompiledPageModule}).
	 *
	 * @throws For any other `.html` file, which is neither a Page nor the HTML template.
	 */
	override compilePageModule(filePath: string, appConfig: EcoPagesAppConfig): EcoPageFile {
		const file = path.resolve(filePath);
		const { pagesDir, htmlTemplatePath } = appConfig.absolutePaths;
		if (!file.startsWith(`${pagesDir}/`) && file !== htmlTemplatePath) {
			throw new Error(
				`[ecopages] ${file} is neither a Page under ${pagesDir} nor the HTML template, so HTML Pages cannot load it.`,
			);
		}

		return requireBuildRuntime(appConfig).htmlPages.loadModule(file);
	}

	override serializeCompiledPageModule(
		module: EcoPageFile,
		context: { rootDir: string; filePath: string },
	): { contents: string } {
		return { contents: `${JSON.stringify(serializeHtmlPageModule(module, context.rootDir))}\n` };
	}

	override reviveCompiledPageModule(contents: string, context: { rootDir: string; filePath: string }): EcoPageFile {
		return reviveHtmlPageModule(JSON.parse(contents) as SerializedHtmlPageModule, context.rootDir);
	}
}
