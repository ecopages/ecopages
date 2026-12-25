import type { EcoPagesAppConfig } from '@ecopages/core';
import type { PluggableList } from 'unified';

/** The name of the Processor `withDocs()` adds, by which an app config is known to be a docs site's. */
export const DOCS_KIT_PROCESSOR_NAME = '@ecopages/docs-kit';

/** What the Processor `withDocs()` adds holds for the route files: the site's own content plugins. */
export type SiteRemarkPlugins = { readonly siteRemarkPlugins: PluggableList };

/**
 * The content plugins the site gave `withDocs()`, so a Generated File reads a page as it was compiled without being
 * given the list again; none when the app config was written without `withDocs()`.
 *
 * @remarks
 * Read by the Processor's name and property, not by its class: a route file is bundled with a copy of the kit of its
 * own, apart from the one `eco.config.ts` loaded.
 */
export function readSiteRemarkPlugins(appConfig: EcoPagesAppConfig): PluggableList {
	const processor: (object & Partial<SiteRemarkPlugins>) | undefined =
		appConfig.processors.get(DOCS_KIT_PROCESSOR_NAME);
	return processor?.siteRemarkPlugins ?? [];
}
