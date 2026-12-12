import MiniSearch from 'minisearch';
import { beforeAll, describe, expect, it } from 'vitest';
import { compactIndex, expandIndex } from './compact-index.ts';
import { ecopagesDevRecords, ecopagesDocsRecords } from './ecopages-docs.test-support.ts';

const FIELDS = ['page', 'text'] as const;
const STORE_FIELDS = ['url', 'snippet'] as const;

function indexOf(records: { id: string; page: string; text: string; url: string; snippet?: string }[]) {
	const index = new MiniSearch({ fields: [...FIELDS], storeFields: [...STORE_FIELDS] });
	index.addAll(records);
	return index.toJSON();
}

describe('the compact index', () => {
	const plain = indexOf([
		{ id: 'a', page: 'Cache', text: 'cache cache cache headers', url: '/a', snippet: 'cache cache' },
		{ id: 'a#b', page: 'Cache', text: 'cached headers', url: '/a', snippet: 'cached headers' },
		{ id: 'c', page: 'Caching', text: 'x', url: '/c' },
	]);

	it('expands to the index MiniSearch wrote, counts, gaps and shared term prefixes included', () => {
		const compact = compactIndex(plain, STORE_FIELDS);

		expect(expandIndex(compact, FIELDS, STORE_FIELDS)).toEqual(plain);
	});

	it('writes each term as one line, the characters it shares with the line before, then its fields', () => {
		const lines = compactIndex(plain, STORE_FIELDS).terms;

		expect(lines).toEqual(['0:x||3', '0:caching|3|', '4:ed||2', '5:|1,1|1x3', '0:headers||1,1']);
	});

	it('refuses an index that numbers its records with gaps', () => {
		expect(() => compactIndex({ ...plain, nextId: plain.documentCount + 1 }, STORE_FIELDS)).toThrow(
			'numbers its records with gaps',
		);
	});

	describe('on the Ecopages docs and developer pages', () => {
		let records: Awaited<ReturnType<typeof ecopagesDocsRecords>> = [];

		beforeAll(async () => {
			records = [...(await ecopagesDocsRecords()), ...(await ecopagesDevRecords())].map((record, number) => ({
				...record,
				id: `${number}:${record.id}`,
			}));
		});

		it('writes an index that answers every query as the index it was made from', () => {
			const direct = new MiniSearch({ fields: ['page', 'heading', 'text'], storeFields: ['url'] });
			direct.addAll(records);
			const queries = ['websocket', 'sitemap exclude', 'defineGet', 'build pipeline', 'hydration island'];
			const loaded = MiniSearch.loadJS(
				expandIndex(compactIndex(direct.toJSON(), ['url']), ['page', 'heading', 'text'], ['url']),
				{ fields: ['page', 'heading', 'text'], storeFields: ['url'] },
			);

			for (const query of queries) {
				expect(loaded.search(query), query).toEqual(direct.search(query));
			}
		});
	});
});
