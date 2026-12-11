import { brotliCompressSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { ecopagesDevRecords, ecopagesDocsRecords } from './ecopages-docs.test-support.ts';
import { miniSearchProvider } from './minisearch.ts';

/**
 * @remarks
 * Measured at 81.4 KiB brotli for the docs and 68.2 KiB for the developer pages, which are two indexes: a search
 * loads only its own collection's. Past a budget, trim that collection's index (body text, snippets) or split it
 * further before raising it.
 */
const INDEX_BROTLI_BUDGET = { docs: 85 * 1024, dev: 72 * 1024 };
/** Measured at 10 ms; the budget leaves room for a slow CI machine. */
const LOAD_BUDGET_MS = 100;
/** Measured at under 2 ms for the slowest query. */
const QUERY_BUDGET_MS = 20;

const QUERIES = {
	docs: ['websocket', 'sitemap exclude', 'defineGet', 'deplyment', 'how do I put my site on a static host'],
	dev: ['build pipeline', 'hmr strategies', 'hydrtion', 'how a matched route becomes HTML'],
};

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

describe.each([
	['docs', 'the Ecopages docs', ecopagesDocsRecords],
	['dev', 'the Ecopages developer pages', ecopagesDevRecords],
] as const)('the MiniSearch index of %s', (name, _corpus, records) => {
	let content = '';

	beforeAll(async () => {
		content = miniSearchProvider.write(await records());
	});

	it('stays within the size budget, compressed with brotli', () => {
		expect(brotliCompressSync(content).length).toBeLessThanOrEqual(INDEX_BROTLI_BUDGET[name]);
	});

	it('loads and answers queries within the latency budget', () => {
		const index = miniSearchProvider.load(content);

		expect(fastest(3, () => miniSearchProvider.load(content))).toBeLessThanOrEqual(LOAD_BUDGET_MS);
		for (const query of QUERIES[name]) {
			expect(
				fastest(3, () => index.search(query)),
				query,
			).toBeLessThanOrEqual(QUERY_BUDGET_MS);
		}
	});
});

describe('the MiniSearch index of the Ecopages docs', () => {
	it('finds the deployment page through a typo', async () => {
		const index = miniSearchProvider.load(miniSearchProvider.write(await ecopagesDocsRecords()));
		const pages = [...new Set(index.search('deplyment').map((hit) => hit.url))];

		expect(pages.slice(0, 5)).toContain('/docs/reference/deployment');
	});
});
