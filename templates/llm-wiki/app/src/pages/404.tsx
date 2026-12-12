import { eco } from '@ecopages/core';
import { docsErrorPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/wiki';
import { docs } from '@/docs.config';
import { WIKI_LAYOUT_OPTIONS } from '@/layouts/wiki-layout-options';

export default eco.page(docsErrorPage(docs, content, { layout: WIKI_LAYOUT_OPTIONS }));
