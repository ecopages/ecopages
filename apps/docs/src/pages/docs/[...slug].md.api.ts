import { ContentScanner } from '@ecopages/content-processor';
import { defineGet } from '@ecopages/core';
import { path } from '@ecopages/file-system/path';
import { entries } from 'ecopages:content/docs';
import { compareDocsEntries, docsFrontmatterSchema } from '@/content/docs';
import { parseDocsCatchAllSegments } from '@/lib/docs/resolve-from-catch-all';
import { expandSnippetFences } from '@/lib/docs/snippet-include';

export const paths = () =>
	entries.filter((entry) => entry.llms !== false).map((entry) => ({ params: { slug: entry.segments } }));

const docsAppRoot = path.cwd();
const scanner = new ContentScanner({
	contentRoot: path.join(docsAppRoot, 'src/content/docs'),
	schema: docsFrontmatterSchema,
	orderBy: compareDocsEntries,
});

export const GET = defineGet({
	handler: async ({ params }) => {
		const slug = parseDocsCatchAllSegments(params.slug).join('/');
		if (!entries.some((entry) => entry.slug === slug && entry.llms !== false)) {
			return new Response(null, { status: 404 });
		}
		const markdown = expandSnippetFences(await scanner.getRawContent(slug), path.resolve(docsAppRoot, '../..'));
		return new Response(markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
	},
});
