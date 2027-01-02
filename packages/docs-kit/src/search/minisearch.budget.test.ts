import { brotliCompressSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CompactIndex } from './compact-index.ts';
import { ecopagesDevRecords, ecopagesDocsRecords } from './ecopages-docs.test-support.ts';
import { miniSearchProvider } from './minisearch.ts';
import type { SearchRecord } from './types.ts';

/**
 * Bytes per Search record: `brotli` of the whole index, as a browser downloads it, and `stored`, the uncompressed
 * values kept for each record.
 *
 * @remarks
 * Per record, so pages can be added without raising a budget. Measured at 123 (docs) and 169 (developer pages)
 * brotli, and 177 and 175 stored. Brotli hides a stored value that repeats another one, which `stored` counts.
 */
const BUDGET = {
	docs: { brotli: 150, stored: 220 },
	dev: { brotli: 205, stored: 220 },
};

const storedValues = (content: string) => (JSON.parse(content) as { index: CompactIndex }).index.stored;

function bytesPerRecord(content: string) {
	const stored = storedValues(content);
	return {
		brotli: brotliCompressSync(content).length / stored.length,
		stored: JSON.stringify(stored).length / stored.length,
	};
}

/** The records of a page of 8 sections, none of whose words is in another record. */
const syntheticPage: SearchRecord[] = Array.from({ length: 8 }, (_, section) => ({
	id: `synthetic-page#section-${section}`,
	url: '/docs/synthetic-page',
	anchor: `section-${section}`,
	page: 'Synthetic page',
	heading: `Section ${section}`,
	section: 'Guides',
	text: Array.from({ length: 80 }, (_, word) => `w${(section * 80 + word).toString(36)}q`).join(' '),
}));

describe.each([
	['docs', 'the Ecopages docs', ecopagesDocsRecords],
	['dev', 'the Ecopages developer pages', ecopagesDevRecords],
] as const)('the size budget of the MiniSearch index of %s', (name, _corpus, loadRecords) => {
	const budget = BUDGET[name];
	let records: SearchRecord[] = [];

	beforeAll(async () => {
		records = await loadRecords();
	});

	it.each([
		['the pages', []],
		['one more page', syntheticPage],
	])('holds %s', (_case, added) => {
		const size = bytesPerRecord(miniSearchProvider.write([...records, ...added]));

		expect(size.brotli).toBeLessThanOrEqual(budget.brotli);
		expect(size.stored).toBeLessThanOrEqual(budget.stored);
	});

	it('is exceeded when each record stores twice the fields', () => {
		const file = JSON.parse(miniSearchProvider.write(records)) as { index: CompactIndex };
		file.index.stored = file.index.stored.map((values) => [...values, ...values]);

		expect(bytesPerRecord(JSON.stringify(file)).stored).toBeGreaterThan(budget.stored);
	});
});
