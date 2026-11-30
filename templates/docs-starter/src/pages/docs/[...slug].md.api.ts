import { ContentScanner } from '@ecopages/content-processor';
import { defineGet } from '@ecopages/core';
import { resolve } from 'node:path';
import { entries } from 'ecopages:content/docs';
import { compareDocsEntries, docsFrontmatterSchema } from '@/content/docs';
import { parseDocsCatchAllSegments } from '@/lib/docs/resolve-from-catch-all';

export const paths = () =>
	entries.filter((entry) => entry.llms !== false).map((entry) => ({ params: { slug: entry.segments } }));

const scanner = new ContentScanner({
	contentRoot: resolve('src/content/docs'),
	schema: docsFrontmatterSchema,
	orderBy: compareDocsEntries,
});

export const GET = defineGet({
	handler: async ({ params }) => {
		const slug = parseDocsCatchAllSegments(params.slug).join('/');
		if (!entries.some((entry) => entry.slug === slug && entry.llms !== false)) {
			return new Response(null, { status: 404 });
		}
		const markdown = await scanner.getRawContent(slug);
		return new Response(markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
	},
});
