import { eco } from '@ecopages/core';
import { docsPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/docs';
import * as server from 'ecopages:content/docs/server';
import { docs } from '@/docs.config';
import { siteLayout } from '@/layouts/site-layout';

export default eco.page(
	docsPage(docs, content, server, { layout: siteLayout, title: (entry) => `Docs | ${entry.title}` }),
);
