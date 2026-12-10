import { brotliCompressSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { ecopagesDocsRecords } from './ecopages-docs.test-support.ts';
import { miniSearchProvider } from './minisearch.ts';

/**
 * @remarks
 * Measured at 85 KiB brotli. Past this budget, trial a provider that splits the index, such as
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
		content = miniSearchProvider.write(await ecopagesDocsRecords());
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
