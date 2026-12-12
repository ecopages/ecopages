import { eco } from '@ecopages/core';
import { docsErrorPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/wiki';
import { docs } from '@/docs.config';
import { WIKI_SIDEBAR_ID } from '@/layouts/wiki-layout';

export default eco.page(docsErrorPage(docs, content, { layout: { sidebarId: WIKI_SIDEBAR_ID } }));
