import { markdownTwinFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';
import { docsContentRemarkPlugins } from '@/lib/docs/content-remark-plugins';

export default markdownTwinFile(docs, entries, { remarkPlugins: docsContentRemarkPlugins });
