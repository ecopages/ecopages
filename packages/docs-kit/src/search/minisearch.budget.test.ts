import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { brotliCompressSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineDocs } from '../config/define-docs.ts';
import { extractDoc } from '../extract/extract-doc.ts';
import { toSearchRecords } from '../files/search-records.ts';
import { contentRemarkPlugins } from '../mdx/content-remark-plugins.ts';
import { miniSearchProvider } from './minisearch.ts';
import type { SearchRecord } from './types.ts';

/** The Ecopages docs: the representative corpus the budgets are set on. */
const CORPUS = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../../apps/docs/src/content/docs');

/**
 * @remarks
 * Measured at 123 KiB brotli, 29 KiB of it snippets. Past this budget, trial a provider that splits the index, such as
 * Pagefind, before raising it.
 */
const INDEX_BROTLI_BUDGET = 150 * 1024;
/** Measured at 10 ms; the budget leaves room for a slow CI machine. */
const LOAD_BUDGET_MS = 100;
/** Measured at under 2 ms for the slowest query. */
const QUERY_BUDGET_MS = 20;

const QUERIES = ['websocket', 'sitemap exclude', 'defineGet', 'deplyment', 'how do I put my site on a static host'];

/** The fastest of `runs` timings, which drops the noise of a garbage collection or a busy machine. */
function fastest(runs: number, task: () => void): number {
	let best = Number.POSITIVE_INFINITY;
	for (let run = 0; run < runs; run++) {
		const start = performance.now();
		task();
		best = Math.min(best, performance.now() - start);
	}
	return best;
}

describe('the MiniSearch index of the Ecopages docs', () => {
	let content = '';

	beforeAll(async () => {
		const docs = defineDocs({
			site: { title: 'Ecopages' },
			collection: { contentDir: 'content/docs', schema: z.object({ title: z.string() }) },
			sections: {},
		});
		const files = await fileSystem.glob(['**/*.mdx'], { cwd: CORPUS });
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
		content = miniSearchProvider.write(records);
	});

	it('stays within the size budget, compressed with brotli', () => {
		expect(brotliCompressSync(content).length).toBeLessThanOrEqual(INDEX_BROTLI_BUDGET);
	});

	it('loads and answers queries within the latency budget', () => {
		const index = miniSearchProvider.load(content);

		expect(fastest(3, () => miniSearchProvider.load(content))).toBeLessThanOrEqual(LOAD_BUDGET_MS);
		for (const query of QUERIES) {
			expect(
				fastest(3, () => index.search(query)),
				query,
			).toBeLessThanOrEqual(QUERY_BUDGET_MS);
		}
	});

	it('finds the deployment page through a typo', () => {
		const pages = [
			...new Set(
				miniSearchProvider
					.load(content)
					.search('deplyment')
					.map((hit) => hit.url),
			),
		];

		expect(pages.slice(0, 5)).toContain('/docs/reference/deployment');
	});
});
