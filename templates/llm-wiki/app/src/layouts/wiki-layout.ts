import { docsLayout } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';
import { wikiCrumbs, wikiNav } from '@/content-nav';

/**
 * The layout of every wiki page, the catalog and the error pages: the kit's docs layout with the wiki sidebar and
 * breadcrumb trail.
 */
export const WikiLayout = docsLayout(docs, {
	nav: wikiNav,
	sidebarId: 'wiki-sidebar',
	crumbs: wikiCrumbs,
});
