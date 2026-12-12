import { entries } from 'ecopages:content/wiki';
import { docsLayout } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';
import { WIKI_LAYOUT_OPTIONS } from './wiki-layout-options';

/**
 * The layout of the catalog: the kit's docs layout with the wiki sidebar, the one the wiki pages render in through
 * `docsPage()`.
 */
export const WikiLayout = docsLayout(docs, { ...WIKI_LAYOUT_OPTIONS, nav: docs.nav(entries) });
