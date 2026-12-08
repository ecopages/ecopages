import { ContentScanner } from '@ecopages/content-processor';
import { eco } from '@ecopages/core';
import { path } from '@ecopages/file-system/path';
import { entries } from 'ecopages:content/docs';
import { compareDocsEntries, docsFrontmatterSchema } from '@/content/docs';
import { parseDocsCatchAllSegments } from '@/lib/docs/resolve-from-catch-all';
import { expandSnippetFences } from '@/lib/docs/snippet-include';

const docsAppRoot = path.cwd();
const scanner = new ContentScanner({
	contentRoot: path.join(docsAppRoot, 'src/content/docs'),
	schema: docsFrontmatterSchema,
	orderBy: compareDocsEntries,
});

export default eco.file({
	paths: async () =>
		entries.filter((entry) => entry.llms !== false).map((entry) => ({ params: { slug: entry.segments } })),
	content: async ({ params }) =>
		expandSnippetFences(
			await scanner.getRawContent(parseDocsCatchAllSegments(params.slug).join('/')),
			path.resolve(docsAppRoot, '../..'),
		),
});
