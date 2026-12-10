import { searchIndexFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { DEV_SECTION_TITLES, devEntryHref } from '@/content/dev';
import { docs } from '@/docs.config';
import { docsContentRemarkPlugins } from '@/lib/docs/content-remark-plugins';
import { devEntries } from '@/lib/dev-nav';

/** The search index of the docs and the developer pages, whose sections say they are the developers'. */
export default searchIndexFile(docs, entries, {
	remarkPlugins: docsContentRemarkPlugins,
	collections: [
		{
			name: 'dev',
			pages: devEntries.map((entry) => ({
				entry,
				path: devEntryHref(entry.slug),
				section: `Developers: ${DEV_SECTION_TITLES[entry.section]}`,
			})),
		},
	],
});
