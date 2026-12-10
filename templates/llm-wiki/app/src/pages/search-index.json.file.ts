import { eco } from '@ecopages/core';
import path from 'node:path';
import { writeWikiSearchIndex } from '@/lib/search/wiki';

/** The wiki's search index, which the palette loads on its first search and `/api/search` answers from. */
export default eco.file({
	content: ({ appConfig }) => writeWikiSearchIndex(path.join(appConfig.absolutePaths.srcDir, 'content/wiki')),
});
