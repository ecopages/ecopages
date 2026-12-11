import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { z } from 'zod';
import { defineDocs } from '../config/define-docs.ts';
import { extractDoc } from '../extract/extract-doc.ts';
import { toSearchRecords } from '../files/search-records.ts';
import { contentRemarkPlugins } from '../mdx/content-remark-plugins.ts';
import type { SearchRecord } from './types.ts';

/** The Ecopages docs: the representative corpus search budgets and ranking are measured on. */
const CORPUS = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../../apps/docs/src/content/docs');

/**
 * The Search records of every page of the Ecopages docs, built as `searchIndexFile` builds them.
 *
 * @remarks
 * Reads the title and description with a regular expression instead of the site's content collection, which needs
 * the app's runtime.
 */
export async function ecopagesDocsRecords(): Promise<SearchRecord[]> {
	const docs = defineDocs({
		site: { title: 'Ecopages', description: 'Ecopages docs.' },
		collection: { contentDir: 'content/docs', schema: z.object({ title: z.string() }) },
		sections: {},
	});
	const files = (await fileSystem.glob(['**/*.mdx'], { cwd: CORPUS })).sort();
	const records: SearchRecord[] = [];
	for (const file of files) {
		const source = await fileSystem.readFile(path.join(CORPUS, file));
		const frontmatter = /^---\n([\s\S]*?)\n---\n/u.exec(source)?.[1] ?? '';
		const title = /^title:\s*["']?(.*?)["']?$/mu.exec(frontmatter)?.[1] ?? '';
		const description = /^description:\s*["']?(.*?)["']?$/mu.exec(frontmatter)?.[1] || undefined;
		const slug = file.replace(/\.mdx$/u, '');
		const entry = { slug, segments: slug.split('/'), title, description };
		const extracted = await extractDoc({ entry, source, remarkPlugins: contentRemarkPlugins() });
		records.push(...toSearchRecords(docs, entry, extracted));
	}
	return records;
}
