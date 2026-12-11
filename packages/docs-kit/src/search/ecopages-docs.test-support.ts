import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { z } from 'zod';
import { defineDocs, type Docs } from '../config/define-docs.ts';
import type { DocsEntry } from '../config/options.ts';
import { extractDoc, type ExtractedDoc } from '../extract/extract-doc.ts';
import { searchRecordsOf, toSearchRecords } from '../files/search-records.ts';
import { contentRemarkPlugins } from '../mdx/content-remark-plugins.ts';
import type { SearchRecord } from './types.ts';

const CONTENT = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../../apps/docs/src/content');

/**
 * The Search records of every page under `apps/docs/src/content/<directory>`, built as `searchIndexFile` builds them.
 *
 * @remarks
 * Reads the title and description with a regular expression instead of the site's content collection, which needs
 * the app's runtime.
 */
async function contentRecords(
	directory: string,
	toRecords: (docs: Docs, entry: DocsEntry, extracted: ExtractedDoc) => SearchRecord[],
): Promise<SearchRecord[]> {
	const corpus = path.join(CONTENT, directory);
	const docs = defineDocs({
		site: { title: 'Ecopages', description: 'Ecopages docs.' },
		collection: { contentDir: `content/${directory}`, schema: z.object({ title: z.string() }) },
		sections: {},
	});
	const files = (await fileSystem.glob(['**/*.mdx'], { cwd: corpus })).sort();
	const records: SearchRecord[] = [];
	for (const file of files) {
		const source = await fileSystem.readFile(path.join(corpus, file));
		const frontmatter = /^---\n([\s\S]*?)\n---\n/u.exec(source)?.[1] ?? '';
		const title = /^title:\s*["']?(.*?)["']?$/mu.exec(frontmatter)?.[1] ?? '';
		const description = /^description:\s*["']?(.*?)["']?$/mu.exec(frontmatter)?.[1] || undefined;
		const slug = file.replace(/\.mdx$/u, '');
		const entry = { slug, segments: slug.split('/'), title, description };
		const extracted = await extractDoc({ entry, source, remarkPlugins: contentRemarkPlugins() });
		records.push(...toRecords(docs, entry, extracted));
	}
	return records;
}

/** The Search records of every page of the Ecopages docs, the corpus of the docs index. */
export function ecopagesDocsRecords(): Promise<SearchRecord[]> {
	return contentRecords('docs', toSearchRecords);
}

/** The Search records of the Ecopages developer pages, at `/dev`, the corpus of the developer index. */
export function ecopagesDevRecords(): Promise<SearchRecord[]> {
	return contentRecords('dev', (_docs, entry, extracted) =>
		searchRecordsOf(
			{ key: entry.slug, url: entry.slug === 'index' ? '/dev' : `/dev/${entry.slug}`, section: 'Developers' },
			extracted,
		),
	);
}
