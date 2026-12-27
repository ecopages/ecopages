import { brotliCompressSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { ecopagesDevRecords, ecopagesDocsRecords } from './ecopages-docs.test-support.ts';
import { miniSearchProvider } from './minisearch.ts';

/**
 * @remarks
 * Measured at 96.4 KiB brotli for the docs, with the upgrade page, and 80.9 KiB for the developer pages, which are
 * two indexes: a search loads only its own collection's. The size follows the pages' content, so a failure here means the content grew:
 * trim that collection's index (body text, snippets) or split it further, or raise the budget on purpose.
 */
const INDEX_BROTLI_BUDGET = { docs: 99 * 1024, dev: 84 * 1024 };

describe.each([
	['docs', 'the Ecopages docs', ecopagesDocsRecords],
	['dev', 'the Ecopages developer pages', ecopagesDevRecords],
] as const)('the MiniSearch index of %s', (name, _corpus, records) => {
	let content = '';

	beforeAll(async () => {
		content = miniSearchProvider.write(await records());
	});

	it('stays within the size budget, compressed with brotli: on a failure trim the content or raise the budget', () => {
		expect(brotliCompressSync(content).length).toBeLessThanOrEqual(INDEX_BROTLI_BUDGET[name]);
	});
});
