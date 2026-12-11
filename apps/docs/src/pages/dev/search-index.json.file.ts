import { collectionSearchIndexFile } from '@ecopages/docs-kit/files';
import { DEV_SECTION_TITLES, devEntryHref } from '@/content/dev';
import { docs } from '@/docs.config';
import { docsContentRemarkPlugins } from '@/lib/docs/content-remark-plugins';
import { devEntries } from '@/lib/dev-nav';

/** The search index of the developer pages, which the developer layout's palette loads. */
export default collectionSearchIndexFile(
	docs,
	{
		name: 'dev',
		pages: devEntries.map((entry) => ({
			entry,
			path: devEntryHref(entry.slug),
			section: DEV_SECTION_TITLES[entry.section],
		})),
	},
	{ remarkPlugins: docsContentRemarkPlugins },
);
