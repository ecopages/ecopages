import { resolve } from 'node:path';
import { ContentScanner } from '@ecopages/content-processor';
import { eco } from '@ecopages/core';
import { entries } from 'ecopages:content/docs';
import { compareDocsEntries, docsFrontmatterSchema } from '@/content/docs';
import { parseDocsCatchAllSegments } from '@/lib/docs/resolve-from-catch-all';

const scanner = new ContentScanner({
	contentRoot: resolve('src/content/docs'),
	schema: docsFrontmatterSchema,
	orderBy: compareDocsEntries,
});

export default eco.file({
	paths: async () =>
		entries.filter((entry) => entry.llms !== false).map((entry) => ({ params: { slug: entry.segments } })),
	content: async ({ params }) => await scanner.getRawContent(parseDocsCatchAllSegments(params.slug).join('/')),
});
