import { docsLayout } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';
import { devCrumbs, devNav } from '@/lib/dev-nav';
import { siteLayout } from './site-layout';

/**
 * The layout of the developer area: the kit's docs layout with the developer sidebar, which persists apart from the
 * docs one by its own `sidebarId`.
 */
export const DevLayout = docsLayout(docs, { ...siteLayout, nav: devNav, sidebarId: 'dev-sidebar', crumbs: devCrumbs });
