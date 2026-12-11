import { eco } from '@ecopages/core';
import { docsErrorPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default eco.page(docsErrorPage(docs, content));
