import { entries } from 'ecopages:content/wiki';
import { docsLayout } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';

/** The id the wiki sidebar persists by across client navigation, shared by every layout that renders it. */
export const WIKI_SIDEBAR_ID = 'wiki-sidebar';

/**
 * The layout of the catalog and the error pages: the kit's docs layout with the wiki sidebar, the one the wiki pages
 * render in through `docsPage()`.
 */
export const WikiLayout = docsLayout(docs, { nav: docs.nav(entries), sidebarId: WIKI_SIDEBAR_ID });
