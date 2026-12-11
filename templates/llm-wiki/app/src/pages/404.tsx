import { eco } from '@ecopages/core';
import { docsErrorPage } from '@ecopages/docs-kit/page';
import { docs } from '@/docs.config';
import { WikiLayout } from '@/layouts/wiki-layout';

export default eco.page(docsErrorPage(docs, undefined, { layout: { component: WikiLayout } }));
