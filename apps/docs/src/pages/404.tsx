import { eco } from '@ecopages/core';
import { docsErrorPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/docs';
import { docs } from '@/docs.config';
import { siteLayout } from '@/layouts/site-layout';

export default eco.page(docsErrorPage(docs, content, { layout: siteLayout }));
