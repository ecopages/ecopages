import { searchIndexFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

/** The search index of the docs, which every page but the developer pages loads; `/dev` has its own. */
export default searchIndexFile(docs, entries);
