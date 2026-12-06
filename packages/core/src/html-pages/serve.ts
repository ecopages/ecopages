import { defineServeIntegration } from '../plugins/define-integration.ts';
import type { ServeIntegration } from '../plugins/integration-plugin.ts';
import {
	HTML_PAGES_INTEGRATION_NAME,
	reviveHtmlPageModule,
	type SerializedHtmlPageModule,
} from './html-page-module.ts';
import { HtmlPageRenderer } from './html-page-renderer.ts';

/**
 * The serve half of core's HTML Pages Integration.
 *
 * @remarks
 * Its renderer reads the module scripts and classic scripts the build recorded, and it revives the Pages the build
 * recorded; compiling Pages and checking templates stay in the build half (`HtmlPagesPlugin`). HTML Pages have no `paths`, so they receive no Params.
 */
export function createServeIntegration(): ServeIntegration {
	return defineServeIntegration({
		name: HTML_PAGES_INTEGRATION_NAME,
		extensions: ['.html'],
		renderer: (base) => new HtmlPageRenderer(base),
		bundlesPageDependencies: false,
		acceptsParams: false,
		integrationDependencies: [],
		reviveCompiledPageModule: (contents, context) =>
			reviveHtmlPageModule(JSON.parse(contents) as SerializedHtmlPageModule, context.rootDir),
	});
}
